"""Backup diário do banco, dentro da API. Liga com ROTINA_DIARIA=1 (no servidor); roda às ROTINA_HORA (padrão 5h, no fuso TZ)."""
import datetime as dt
import glob
import os
import sqlite3
import threading
import time
import traceback
from contextlib import closing

import cadastro

BACKUPS = 14  # dias de backup guardados


def backup():
    pasta = os.path.join(os.path.dirname(cadastro.DB), "backup")
    os.makedirs(pasta, exist_ok=True)
    destino = os.path.join(pasta, f"dados-{dt.date.today():%Y-%m-%d}.db")
    with closing(sqlite3.connect(cadastro.DB)) as origem, closing(sqlite3.connect(destino)) as copia:
        origem.backup(copia)  # cópia consistente mesmo com a API gravando
    for velho in sorted(glob.glob(os.path.join(pasta, "dados-*.db")))[:-BACKUPS]:
        os.remove(velho)
    return destino


def _laco(hora):
    while True:
        agora = dt.datetime.now()
        proxima = agora.replace(hour=hora, minute=0, second=0, microsecond=0)
        if proxima <= agora:
            proxima += dt.timedelta(days=1)
        time.sleep((proxima - agora).total_seconds())
        try:
            print(f"[backup] ok: {backup()}", flush=True)
        except Exception:  # registra e tenta de novo no dia seguinte
            print(f"[backup] falhou\n{traceback.format_exc()}", flush=True)


def iniciar():
    if os.environ.get("ROTINA_DIARIA") == "1":
        threading.Thread(target=_laco, args=(int(os.environ.get("ROTINA_HORA", "5")),), daemon=True).start()
