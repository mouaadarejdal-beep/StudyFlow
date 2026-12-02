"""Directory-relative file operations for explicitly attached Linux subject roots."""

import ctypes
import errno
import hashlib
import os
import stat
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4


class Collision(ValueError):
    pass


class RevisionConflict(ValueError):
    pass


class MissingFile(LookupError):
    pass


class UnsafePath(ValueError):
    pass


DIR = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
FILE = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
STAGING = ".studyflow-stage-"
BLOCK = 128 * 1024


def parts(path):
    if not path:
        return []
    names = path.split("/")
    if len(os.fsencode(path)) > 4096 or any(
        name in ("", ".", "..") or "\0" in name or name.startswith(STAGING)
        or len(os.fsencode(name)) > 255 for name in names
    ):
        raise ValueError("Choose a valid relative path inside the subject folder.")
    return names


def directory_choice(path, create):
    candidate = Path(path).expanduser()
    if not candidate.is_absolute():
        raise ValueError("Enter an absolute Fedora folder path.")
    candidate = candidate.resolve()
    home = Path.home().resolve()
    if candidate == home or candidate in home.parents:
        raise ValueError("Choose a specific subject folder.")
    if create:
        try:
            candidate.mkdir()
        except FileExistsError as exc:
            raise Collision("That path already exists. Choose Attach existing folder.") from exc
    if not candidate.is_dir():
        raise ValueError("Choose an existing folder or its existing parent.")
    return candidate


@contextmanager
def directory(root, path="", *, create=False):
    names = parts(path)
    fd = None
    try:
        fd = os.open(root["path"], DIR)
        info = os.fstat(fd)
        if (info.st_dev, info.st_ino) != (root["device"], root["inode"]):
            raise MissingFile("The attached subject folder has moved or been replaced.")
        for name in names:
            if create:
                try:
                    os.mkdir(name, dir_fd=fd)
                except FileExistsError:
                    pass
            child = os.open(name, DIR, dir_fd=fd)
            os.close(fd)
            fd = child
        yield fd
    except FileNotFoundError as exc:
        raise MissingFile("The folder or file is missing.") from exc
    except OSError as exc:
        if exc.errno in (errno.ELOOP, errno.ENOTDIR):
            raise UnsafePath("Subject files must use ordinary folders and files. Symbolic links are skipped.") from exc
        raise
    finally:
        if fd is not None:
            os.close(fd)


@contextmanager
def parent(root, path, *, create=False):
    names = parts(path)
    if not names:
        raise ValueError("Enter a filename or folder name.")
    with directory(root, "/".join(names[:-1]), create=create) as fd:
        yield fd, names[-1]


@contextmanager
def opened(root, path):
    with parent(root, path) as (fd, name):
        with open_regular(fd, name) as source:
            yield source


def open_regular(fd, name):
    descriptor = os.open(name, FILE, dir_fd=fd)
    try:
        if not stat.S_ISREG(os.fstat(descriptor).st_mode):
            raise ValueError("Choose an ordinary file.")
        return os.fdopen(descriptor, "rb")
    except BaseException:
        os.close(descriptor)
        raise


def info(root, path):
    with opened(root, path) as source:
        return os.fstat(source.fileno())


def digest(source):
    return hashlib.file_digest(source, "sha256").hexdigest()


@contextmanager
def staging(fd):
    name = STAGING + uuid4().hex
    descriptor = os.open(name, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600, dir_fd=fd)
    try:
        with os.fdopen(descriptor, "wb") as target:
            yield target, name
    finally:
        try:
            os.unlink(name, dir_fd=fd)
        except FileNotFoundError:
            pass


def publish(fd, temporary, name):
    try:
        os.link(temporary, name, src_dir_fd=fd, dst_dir_fd=fd, follow_symlinks=False)
    except FileExistsError as exc:
        raise Collision("A file already exists at that path.") from exc
    os.fsync(fd)


def sync(target):
    target.flush()
    os.fsync(target.fileno())


def create_file(root, path, content, *, parents=False):
    with parent(root, path, create=parents) as (fd, name), staging(fd) as (target, temporary):
        target.write(content)
        sync(target)
        publish(fd, temporary, name)
        return os.fstat(target.fileno())


def _rename(old_fd, old, new_fd, new, flags):
    # Linux renameat2 provides atomic no-clobber moves and exchanges.
    rename = ctypes.CDLL(None, use_errno=True).renameat2
    result = rename(old_fd, os.fsencode(old), new_fd, os.fsencode(new), flags)
    if result:
        error = ctypes.get_errno()
        if error == errno.EEXIST:
            raise Collision("A file or folder already exists at that path.")
        raise OSError(error, os.strerror(error), new)


def move(root, old, new, *, is_directory=False):
    with parent(root, old) as (src, before), parent(root, new) as (dst, after):
        current = os.stat(before, dir_fd=src, follow_symlinks=False)
        expected = stat.S_ISDIR if is_directory else stat.S_ISREG
        if not expected(current.st_mode):
            raise ValueError("Only ordinary files and folders can be moved.")
        _rename(src, before, dst, after, 1)
        os.fsync(src)
        os.fsync(dst)


def replace(root, path, content, expected):
    with parent(root, path) as (fd, name), staging(fd) as (target, temporary):
        with open_regular(fd, name) as current:
            if digest(current) != expected:
                raise RevisionConflict("The file changed on disk. Your draft is retained.")
            os.fchmod(target.fileno(), stat.S_IMODE(os.fstat(current.fileno()).st_mode) & 0o777)
        target.write(content)
        sync(target)
        # Compare what the exchange displaced, including an edit just before the swap.
        _rename(fd, temporary, fd, name, 2)
        try:
            with open_regular(fd, temporary) as displaced:
                matches = digest(displaced) == expected
        except (OSError, ValueError):
            matches = False
        if not matches:
            new = os.fstat(target.fileno())
            try:
                at_path = os.stat(name, dir_fd=fd, follow_symlinks=False)
            except FileNotFoundError:
                at_path = None
            if at_path and (new.st_dev, new.st_ino) == (at_path.st_dev, at_path.st_ino):
                _rename(fd, temporary, fd, name, 2)
            else:
                _rename(fd, temporary, fd, "StudyFlow recovery " + uuid4().hex, 1)
            os.fsync(fd)
            raise RevisionConflict("The file changed while saving. Your draft is retained.")
        os.fsync(fd)
        return os.fstat(target.fileno())
