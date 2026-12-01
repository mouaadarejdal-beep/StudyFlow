import sqlite3
from contextlib import closing

import streamlit as st

from studyflow import ui
from studyflow.ai import AIError, Engine, Ollama
from studyflow.db import connect

st.set_page_config(page_title="StudyFlow", page_icon="📚", layout="wide")


@st.cache_data(ttl=10, show_spinner=False)
def status():
    return Ollama().status()


ui.sidebar(status())
st.title(ui.current())
try:
    with closing(connect()) as db:
        ui.VIEWS[ui.current()](db, Engine(db))
except (AIError, ValueError, sqlite3.Error) as exc:
    st.error(str(exc))
