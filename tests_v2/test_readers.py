import socket
import subprocess
import tempfile
import unittest
from email.message import Message
from pathlib import Path
from unittest.mock import patch

from studyflow.v2.projects import staged
from studyflow.v2.webreader import read_public


class ExternalReaders(unittest.TestCase):
    def test_git_uses_existing_index_without_changing_it(self):
        with tempfile.TemporaryDirectory() as d:
            subprocess.run(["git", "init", "-q", d], check=True)
            Path(d, "lesson.c").write_text("int main(void){return 0;}")
            subprocess.run(["git", "-C", d, "add", "lesson.c"], check=True)
            index = Path(d, ".git/index").read_bytes()
            self.assertEqual(
                staged(d)["changes"], [{"status": "A", "file": "lesson.c"}]
            )
            self.assertEqual(Path(d, ".git/index").read_bytes(), index)

    def test_public_reader_rejects_private_destination(self):
        with patch(
            "studyflow.v2.webreader.socket.getaddrinfo",
            return_value=[
                (socket.AF_INET, socket.SOCK_STREAM, 0, "", ("127.0.0.1", 80))
            ],
        ):
            with self.assertRaisesRegex(ValueError, "public"):
                read_public("http://example.test/lesson")

    def test_readable_page_omits_script_and_navigation(self):
        with (
            patch(
                "studyflow.v2.webreader.socket.getaddrinfo",
                return_value=[
                    (socket.AF_INET, socket.SOCK_STREAM, 0, "", ("93.184.216.34", 443))
                ],
            ),
            patch("studyflow.v2.webreader.http.client.HTTPSConnection") as conn,
        ):
            res = conn.return_value.getresponse.return_value
            res.status = 200
            res.headers = Message()
            res.headers["Content-Type"] = "text/html"
            res.read.return_value = (
                b"<nav>menu</nav><script>code</script><p>A binary tree.</p>"
            )
            self.assertEqual(
                read_public("https://example.test/lesson")["text"], "A binary tree."
            )
