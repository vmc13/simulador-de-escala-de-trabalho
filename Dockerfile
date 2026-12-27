# API (FastAPI + OR-Tools): sem domínio público, volume em /app/dados. Uma instância por empresa.
FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONIOENCODING=utf-8 TZ=America/Sao_Paulo \
    DB_PATH=/app/dados/dados.db ROTINA_DIARIA=1
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY *.py calendario.csv ./
RUN mkdir -p /app/dados
EXPOSE 8000
# 1 worker: o backup diário roda uma vez só e o SQLite não disputa escrita.
CMD ["uvicorn", "api:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
