"""Regras de escala, cobertura, remanejamento e virada de mês. Rodar: .venv/Scripts/pytest"""
import datetime as dt

import pytest

import cadastro
import escala

REGRAS = dict(cadastro.REGRAS)
LOJA = {"nome": "LOJA", "dias": {str(d): ["15:40", "23:30"] for d in range(7)}, "intervalo_min": 30, "ciclico": True}


def pessoas(n, setor="Produção", sexo=None, **extra):
    return [{"id": f"{setor}{k}", "nome": f"{setor} {k}", "setor": setor, "sexo": sexo, "turno": LOJA, "fora": {}, **extra}
            for k in range(n)]


def info(dias, pico=(), feriado=(), fechado=()):
    return {d: {"dsem": d.weekday(), "pedidos": 100 + 50 * (d.weekday() >= 4), "peso": 0.5 + 0.1 * (d.weekday() >= 4),
                "pico": d in pico, "feriado": d in feriado, "fechado": d in fechado} for d in dias}


def rodar(ps, ano=2027, mes=1, minimo=None, necessidade=None, historico=None, fixos=None, **kw):
    dias = escala.horizonte(ano, mes)
    inf = info(dias, **kw)
    r = escala.gerar(ps, dias, inf, necessidade or {}, minimo or {}, REGRAS, historico, fixos, segundos=30)
    assert r["status"] in ("otima", "boa"), r
    mes_dias = [d for d in dias if d.month == mes]
    v = escala.validar(ps, dias, mes_dias, r["celulas"], inf, necessidade or {}, minimo or {}, REGRAS, historico)
    return dias, r["celulas"], v


def erros(v, regra=None):
    return [p for p in v["problemas"] if p["nivel"] == "erro" and (regra is None or p["regra"] == regra)]


def test_horizonte_sao_semanas_inteiras():
    d = escala.horizonte(2027, 1)
    assert d[0] == dt.date(2026, 12, 28) and d[-1] == dt.date(2027, 1, 31) and len(d) % 7 == 0


def test_5x2_duas_folgas_por_semana_e_sem_erros():
    dias, cel, v = rodar(pessoas(8), minimo={"Produção": 3})
    for p, c in cel.items():
        for k in range(0, len(dias), 7):
            assert [c[d] for d in dias[k:k + 7]].count("F") == 2
    assert not erros(v)


def test_dias_seguidos_e_domingos():
    dias, cel, v = rodar(pessoas(6, sexo="M") + pessoas(6, setor="Atendimento", sexo="F"))
    for p, c in cel.items():
        seq = 0
        for d in dias:
            seq = seq + 1 if c[d] == "T" else 0
            assert seq <= REGRAS["max_dias_seguidos"]
        doms = [c[d] for d in dias if d.weekday() == 6]
        a_cada = 2 if p.startswith("Atendimento") else 3
        assert all("F" in doms[k:k + a_cada] for k in range(len(doms) - a_cada + 1)), (p, doms)
    assert not erros(v)


def test_folga_evita_pico_e_fim_de_semana():
    dias = escala.horizonte(2027, 3)
    picos = {d for d in dias if d.weekday() == 4}  # sextas de pico
    _, cel, _ = rodar(pessoas(10, sexo="M"), mes=3, minimo={"Produção": 3}, pico=picos)
    folgas = [d for c in cel.values() for d, e in c.items() if e == "F"]
    assert sum(d in picos for d in folgas) == 0
    sabados = sum(d.weekday() == 5 and d.month == 3 for d in folgas)
    assert sabados == 0  # sem necessidade de cobertura em outro dia, ninguém folga no sábado


def test_minimo_nao_e_reduzido_e_deficit_aparece():
    # 4 pessoas em 5x2 = 20 pessoas-dia por semana; mínimo 3 por dia exige 21 → falta gente em algum dia.
    _, _, v = rodar(pessoas(4), minimo={"Produção": 3})
    assert erros(v, "cobertura mínima")
    assert escala.deficit(v)["Produção"]["abaixo_do_minimo"] == 1


def test_necessidade_pela_demanda():
    dias = escala.horizonte(2027, 1)
    nec = {"Produção": {d: 8 for d in dias}}
    _, _, v = rodar(pessoas(6), minimo={"Produção": 2}, necessidade=nec)
    assert escala.deficit(v)["Produção"]["abaixo_da_demanda"] >= 2


def test_ferias_e_remanejamento():
    ps = pessoas(5)
    dias = escala.horizonte(2027, 1)
    ps[0]["fora"] = {d: "X" for d in dias[7:21]}
    ps[1]["fora"] = {d: "O" for d in dias[:14]}  # remanejado para outra unidade nas duas primeiras semanas
    _, cel, v = rodar(ps, minimo={"Produção": 2})
    assert all(cel["Produção0"][d] == "X" for d in dias[7:21])
    assert all(cel["Produção1"][d] == "O" for d in dias[:14])
    for d in dias[:14]:  # quem foi remanejado não conta na cobertura
        assert v["cobertura"]["Produção"].get(d.isoformat(), {"escalados": 0})["escalados"] <= 4
    assert not erros(v, "repouso semanal")


def test_transicao_entre_meses():
    # Fevereiro emenda com janeiro: quem trabalhou os últimos 6 dias e os 2 últimos domingos de janeiro
    # precisa folgar logo no começo do horizonte.
    dias = escala.horizonte(2027, 2)
    antes = [dias[0] - dt.timedelta(days=k) for k in range(1, 15)]
    hist = {"Produção0": {d: "T" for d in antes}}
    for d in antes:
        if d.weekday() in (1, 2) and d < dias[0] - dt.timedelta(days=6):
            hist["Produção0"][d] = "F"
    _, cel, v = rodar(pessoas(5), mes=2, historico=hist)
    c = cel["Produção0"]
    assert c[dias[0]] == "F"  # 6 dias seguidos antes: o 1º dia do horizonte é folga
    assert c[dias[6]] == "F"  # 2 domingos trabalhados (regra das mulheres): o 1º domingo é folga
    assert not erros(v)


def test_dias_travados_da_escala_anterior_sao_mantidos():
    dias = escala.horizonte(2027, 2)
    fixos = {("Produção0", dias[0]): "F", ("Produção0", dias[1]): "T"}
    _, cel, _ = rodar(pessoas(5), mes=2, fixos=fixos)
    assert cel["Produção0"][dias[0]] == "F" and cel["Produção0"][dias[1]] == "T"


def test_convocacao_sem_compensacao_e_erro():
    dias, cel, _ = rodar(pessoas(5, sexo="M"))
    c = cel["Produção0"]
    semana = dias[7:14]
    folga = next(d for d in semana if c[d] == "F")
    c[folga] = "C"
    v = escala.validar(pessoas(5, sexo="M"), dias, [d for d in dias if d.month == 1], cel, info(dias), {}, {}, REGRAS)
    assert any("Convocação sem folga compensatória" in p["mensagem"] for p in erros(v, "repouso semanal"))
    assert any(p["regra"] == "convocação" for p in v["problemas"])
    # com folga compensatória na mesma semana, só sobra o aviso para o DP
    outro = next(d for d in semana if c[d] == "T")
    c[outro] = "F"
    v = escala.validar(pessoas(5, sexo="M"), dias, [d for d in dias if d.month == 1], cel, info(dias), {}, {}, REGRAS)
    assert not erros(v) and any(p["regra"] == "convocação" for p in v["problemas"])


def test_feriado_sem_expediente_nao_e_folga_semanal():
    dias = escala.horizonte(2027, 3)
    sexta_santa = dt.date(2027, 3, 26)
    _, cel, v = rodar(pessoas(5, sexo="M"), mes=3, fechado={sexta_santa}, feriado={sexta_santa})
    semana = [d for d in dias if d.isocalendar()[1] == sexta_santa.isocalendar()[1]]
    for c in cel.values():
        assert c[sexta_santa] == "L" and [c[d] for d in semana].count("F") == 2
    assert not erros(v)


def test_turno_fixo_fora_da_lei_e_apontado():
    cd = {"nome": "CD", "dias": {str(d): ["07:00", "15:00"] for d in range(6)}, "intervalo_min": 60, "ciclico": False}
    ps = [{"id": "a", "nome": "A", "setor": "Produção", "sexo": "M", "turno": cd, "fora": {}}]
    _, cel, v = rodar(ps)
    assert all(cel["a"][d] == ("F" if d.weekday() == 6 else "T") for d in cel["a"])  # horário do turno não muda
    assert erros(v, "repouso semanal")  # 6x1 não dá 2 folgas por semana


def test_intervalo_de_30_min_gera_aviso():
    _, _, v = rodar(pessoas(5))
    assert any(p["regra"] == "intervalo" and p["nivel"] == "aviso" for p in v["problemas"])


def test_ler_turno():
    t = cadastro.ler_turno("Seg-qui 08:00-18:00, sex 08:00-17:00, folga domingo")
    assert t == {"0": ["08:00", "18:00"], "1": ["08:00", "18:00"], "2": ["08:00", "18:00"], "3": ["08:00", "18:00"],
                 "4": ["08:00", "17:00"]}
    assert cadastro.horas("15:40", "23:30", 30) == pytest.approx(7 + 1 / 3)
    # hora noturna reduzida: 15:40–00:14 dá 41h56 em 5 dias, como no cálculo do DP
    assert 5 * cadastro.horas_computadas("15:40", "00:14", 30) == pytest.approx(41 + 56 / 60, abs=0.01)
    assert cadastro.horas_computadas("08:00", "17:00", 60) == pytest.approx(8)


def test_domingo_do_fim_do_mes_anterior_conta():
    # Janeiro terminou num domingo trabalhado (31/01) e o anterior (24/01) foi de folga:
    # pela regra de 2 semanas, o primeiro domingo de fevereiro (07/02) tem de ser folga.
    dias = escala.horizonte(2027, 2)
    hist = {"Produção0": {dt.date(2027, 1, 24): "F", dt.date(2027, 1, 31): "T"}}
    _, cel, v = rodar(pessoas(5), mes=2, historico=hist)
    assert cel["Produção0"][dt.date(2027, 2, 7)] == "F"
    assert not erros(v, "domingo")


def test_jornada_42h_ate_a_virada_e_40h_depois():
    r = dict(REGRAS, horas_semana_max=42, horas_semana_max_final=40)
    semana = lambda ini: [ini + dt.timedelta(days=k) for k in range(7)]
    assert escala.limite_semana(r, semana(dt.date(2027, 12, 6))) == 42
    assert escala.limite_semana(r, semana(dt.date(2027, 12, 13))) == 40  # semana que chega a 16/12
    assert escala.limite_semana(dict(r, jornada_final=True), semana(dt.date(2027, 1, 4))) == 40


def test_divida_de_domingo_do_mes_anterior_nao_esvazia_o_setor():
    # Dezembro sem nenhum domingo de folga (como a escala do DP): todos "devem" folga em 03/01/2027.
    ps = pessoas(6, sexo="M")
    dez = [dt.date(2026, 12, d) for d in range(1, 32)]
    hist = {p["id"]: {d: ("F" if d.weekday() in (0, 1) else "T") for d in dez} for p in ps}
    dias, cel, _ = rodar(ps, minimo={"Produção": 3}, historico=hist)
    d3 = dt.date(2027, 1, 3)
    if d3 in dias:
        assert sum(cel[p["id"]][d3] == "T" for p in ps) >= 3  # o mínimo do setor vale mais que a dívida
    # e quem não folgou em 03/01 folga no domingo seguinte (aí a regra volta a ser obrigatória)
    for p in ps:
        if cel[p["id"]].get(d3) == "T":
            assert cel[p["id"]][dt.date(2027, 1, 10)] == "F"


def test_minimo_por_dia_da_semana():
    # 8 homens: no domingo precisa de 5, no meio da semana de 2
    ps = pessoas(8, sexo="M")
    dias, cel, v = rodar(ps, minimo={"Produção": [2, 2, 2, 2, 3, 4, 5]})
    for d in dias:
        if d.month == 1:
            esc = sum(cel[p["id"]][d] in ("T", "C") for p in ps)
            assert esc >= [2, 2, 2, 2, 3, 4, 5][d.weekday()], d
    assert not erros(v, "cobertura mínima")


def test_minimo_da_loja_sobrescreve_o_geral_dia_a_dia(monkeypatch):
    cfg = {"minimo_geral": {"Produção": [3, 3, 3, 3, 4, 5, 5]}, "minimo:Leste": {"Produção": [None] * 6 + [7]}}
    monkeypatch.setattr(cadastro, "config", lambda chave, padrao=None: cfg.get(chave, padrao))
    assert cadastro.minimos("Leste")["Produção"] == [3, 3, 3, 3, 4, 5, 7]
    assert cadastro.minimos("Sul")["Produção"] == [3, 3, 3, 3, 4, 5, 5]
    assert "Atendimento" not in cadastro.minimos("Sul")  # setor sem configuração não tem mínimo


def test_pedido_de_folga_e_atendido_quando_ha_gente():
    pedidos = {dt.date(2027, 1, 15), dt.date(2027, 1, 16)}  # sexta e sábado: dias fortes
    ps = pessoas(8, sexo="M")
    ps[0]["pedidos"] = pedidos
    dias, cel, v = rodar(ps, minimo={"Produção": 3})
    assert all(cel["Produção0"][d] == "F" for d in pedidos)
    assert not [p for p in v["problemas"] if p["regra"] == "pedido de folga"]


def test_dia_sem_folga_so_cede_a_lei():
    """Sexta a domingo sem folga: zero na sexta e no sábado; no domingo, só a que a lei exige, com aviso."""
    ps = pessoas(8, sexo="M", sem_folga={4, 5, 6})
    dias, cel, v = rodar(ps, necessidade={"Produção": {d: 7 for d in escala.horizonte(2027, 1)}})
    assert not any(c[d] == "F" for c in cel.values() for d in dias if d.weekday() in (4, 5))
    assert all(any(c[d] == "F" for d in dias if d.weekday() == 6) for c in cel.values())
    assert not erros(v)
    assert {p["regra"] for p in v["problemas"]} >= {"dia sem folga"}


def test_dia_sem_folga_por_sexo():
    ps = pessoas(5, sexo="M", sem_folga={1}) + pessoas(5, setor="Atendimento", sexo="F", sem_folga={2})
    dias, cel, _ = rodar(ps)
    for pid, c in cel.items():
        assert not any(c[d] == "F" for d in dias if d.weekday() == (2 if pid.startswith("Atendimento") else 1))


def test_modelos_de_dias_sem_folga(tmp_path, monkeypatch):
    monkeypatch.setattr(cadastro, "DB", str(tmp_path / "t.db"))
    with cadastro.conectar() as con:
        con.execute("insert into unidade (nome, tipo) values ('Sul', 'loja'), ('Norte', 'loja')")
    m = {"nome": "Fim de semana", "todos": [4, 5], "M": [], "F": [0], "unidades": ["Sul"]}
    cadastro.salvar_modelos_folga([m])
    assert cadastro.modelo_folga("Norte") is None and cadastro.sem_folga(None, "M") == set()
    assert cadastro.sem_folga(cadastro.modelo_folga("Sul"), "M") == {4, 5}
    assert cadastro.sem_folga(cadastro.modelo_folga("Sul"), None) == {0, 4, 5}  # sexo vazio segue as mulheres
    for ruim in ([{**m, "nome": " "}], [m, {**m, "unidades": []}], [m, {**m, "nome": "Outro"}],
                 [{**m, "todos": []  , "F": []}], [{**m, "todos": [0, 1, 2, 3, 4, 5]}]):
        with pytest.raises(ValueError):
            cadastro.salvar_modelos_folga(ruim)
    assert cadastro.modelos_folga() == [m]  # nada foi gravado pela metade


def test_folgas_da_semana_nos_dias_escolhidos(monkeypatch):
    monkeypatch.setitem(REGRAS, "folgas_dias", [0, 1, 2, 3])
    dias = escala.horizonte(2027, 1)
    fechado = {dt.date(2027, 1, 11), dt.date(2027, 1, 12), dt.date(2027, 1, 13)}  # sobra só a quinta: não pode travar
    dias, cel, v = rodar(pessoas(6), fechado=fechado)
    for c in cel.values():
        for k in range(0, len(dias), 7):
            if not fechado & set(dias[k:k + 7]):
                assert sum(c[d] == "F" for d in dias[k:k + 4]) >= 2
    assert not erros(v)
    # turno de dias fixos (CD, folga sáb e dom) não é cobrado pelos dias da regra
    fixo = {**LOJA, "dias": {str(d): ["07:00", "15:00"] for d in range(5)}, "ciclico": False}
    _, _, v = rodar(pessoas(2, sexo="M", turno=fixo))
    assert not [p for p in v["problemas"] if p["regra"] == "dias da folga"]


def maior_folga(c, dias):
    seq = maior = 0
    for d in dias:
        seq = seq + 1 if c[d] in ("F", "L") else 0
        maior = max(maior, seq)
    return maior


def test_maximo_de_folgas_seguidas(monkeypatch):
    seguidas = lambda v: [p for p in v["problemas"] if p["regra"] == "folgas seguidas"]
    # Folgas de seg a qua + domingo da lei: sem o limite, juntam dom, seg e ter. Vem de dois dias de folga em dezembro.
    monkeypatch.setitem(REGRAS, "folgas_dias", [0, 1, 2])
    antes = {dt.date(2026, 12, 26): "F", dt.date(2026, 12, 27): "F"}
    ps = pessoas(6)
    dias, cel, v = rodar(ps, historico={p["id"]: antes for p in ps}, fechado={dt.date(2027, 1, 14)})
    assert all(maior_folga(c, dias) <= 2 and c[dias[0]] == "T" for c in cel.values())
    assert not seguidas(v) and not erros(v)
    # Edição à mão com 3 seguidas: respeita e avisa.
    fixos = {(ps[0]["id"], dt.date(2027, 1, k)): "F" for k in (17, 18, 19)}
    _, _, v = rodar(ps, fixos=fixos)
    assert [(p["pessoa"], p["data"]) for p in seguidas(v)] == [(ps[0]["nome"], "2027-01-19")]
    # Com 1, as folgas nunca ficam juntas.
    monkeypatch.setitem(REGRAS, "folgas_dias", list(range(7)))
    monkeypatch.setitem(REGRAS, "max_folgas_seguidas", 1)
    dias, cel, v = rodar(ps)
    assert all(maior_folga(c, dias) == 1 for c in cel.values()) and not erros(v)


def test_dias_de_folga_precisam_caber(tmp_path, monkeypatch):
    monkeypatch.setattr(cadastro, "DB", str(tmp_path / "t.db"))
    cadastro.salvar_regras({"folgas_dias": [3, 0, 1, 2]})
    assert cadastro.regras()["folgas_dias"] == [0, 1, 2, 3] and cadastro.faixa_dias([0, 1, 2, 3]) == "seg a qui"
    modelo = {"nome": "M", "todos": [0, 1, 2], "M": [], "F": [], "unidades": []}
    with pytest.raises(ValueError):
        cadastro.salvar_modelos_folga([modelo])  # só sobraria a quinta
    with pytest.raises(ValueError):
        cadastro.salvar_regras({"folgas_dias": [0]})
    cadastro.salvar_regras({})
    cadastro.salvar_modelos_folga([modelo])
    with pytest.raises(ValueError):
        cadastro.salvar_regras({"folgas_dias": [0, 1, 2, 3]})
    assert cadastro.regras()["folgas_dias"] == list(range(7))


T1236 = {"nome": "12x36", "dias": {str(d): ["11:30", "23:30"] for d in range(7)}, "intervalo_min": 60, "ciclico": False, "regime": "12x36"}


def test_12x36_alterna_e_equilibra_os_grupos():
    dias, cel, v = rodar(pessoas(8, turno=T1236) + pessoas(6, setor="Atendimento"), minimo={"Produção": 4, "Atendimento": 2})
    for pid, c in cel.items():
        if pid.startswith("Produção"):
            assert all((c[a] == "T") != (c[b] == "T") for a, b in zip(dias, dias[1:]))
    assert all(sum(cel[f"Produção{k}"][d] == "T" for k in range(8)) == 4 for d in dias)
    assert not erros(v) and not [p for p in v["problemas"] if p["regra"] in ("média de horas", "dias da folga")]


def test_12x36_continua_do_mes_anterior_e_aceita_ferias():
    ferias = {dt.date(2027, 2, d): "X" for d in range(5, 10)}
    ps = pessoas(1, turno=T1236, ancora=dt.date(2027, 1, 31), fora=ferias)
    dias, cel, v = rodar(ps, mes=2)
    c = cel["Produção0"]
    assert [c[dt.date(2027, 2, d)] for d in (1, 2, 3, 4)] == ["F", "T", "F", "T"]
    assert c[dt.date(2027, 2, 6)] == "X" and c[dt.date(2027, 2, 10)] == "T"
    assert not erros(v, "descanso entre plantões")
    c[dt.date(2027, 2, 3)] = "T"  # edição que quebra o descanso
    v = escala.validar(ps, dias, [d for d in dias if d.month == 2], cel, info(dias), {}, {}, REGRAS)
    assert len(erros(v, "descanso entre plantões")) == 2


def test_12x36_edicao_muda_o_grupo_e_media_acima_do_limite_avisa():
    fixos = {("Produção0", dt.date(2027, 1, 4)): "F", ("Produção1", dt.date(2027, 1, 4)): "F"}
    _, cel, _ = rodar(pessoas(2, turno=T1236), fixos=fixos)
    assert all(c[dt.date(2027, 1, 5)] == "T" and c[dt.date(2027, 1, 6)] == "F" for c in cel.values())
    dias = escala.horizonte(2027, 1)
    mes = [d for d in dias if d.month == 1]
    ps = pessoas(1, turno=T1236)
    cel = {"Produção0": {d: "T" if d.day % 2 else "F" for d in dias}}  # 16 plantões
    v = escala.validar(ps, dias, mes, cel, info(dias), {}, {}, dict(REGRAS, jornada_final=True))
    assert any(p["regra"] == "média de horas" for p in v["problemas"])


def test_sem_expediente_fora_de_feriado_vale_como_folga():
    segunda = dt.date(2027, 3, 8)
    _, cel, v = rodar(pessoas(5, sexo="M"), mes=3, fechado={segunda}, minimo={"Produção": 3})
    semana = [segunda + dt.timedelta(days=k) for k in range(7)]
    assert all(c[segunda] == "L" and [c[d] for d in semana].count("F") == 1 for c in cel.values())
    assert not erros(v)
    cel["Produção0"][segunda] = "T"  # escala aprovada antes de marcar o fechamento
    dias = escala.horizonte(2027, 3)
    v = escala.validar(pessoas(5, sexo="M"), dias, [d for d in dias if d.month == 3], cel, info(dias, fechado={segunda}), {}, {}, REGRAS)
    assert any(p["regra"] == "sem expediente" for p in v["problemas"])


def test_sem_expediente_semana_inteira_e_turno_fixo():
    dias = escala.horizonte(2027, 3)
    semana = set(dias[7:14])
    _, _, v = rodar(pessoas(3, sexo="M"), mes=3, fechado=semana)
    assert not erros(v)
    _, _, v = rodar(pessoas(3, sexo="M"), mes=3, fechado=semana, feriado=semana)  # não pode travar o motor
    fixo = {**LOJA, "dias": {str(d): ["07:00", "15:00"] for d in range(5)}, "ciclico": False}
    _, cel, v = rodar(pessoas(1, sexo="M", turno=fixo), mes=3, fechado={dt.date(2027, 3, 12), dt.date(2027, 3, 13)}, feriado={dt.date(2027, 3, 12), dt.date(2027, 3, 13)})
    c = cel["Produção0"]
    assert c[dt.date(2027, 3, 12)] == "L" and c[dt.date(2027, 3, 13)] == "F" and not erros(v, "repouso semanal")


def test_sem_minimo_nem_movimento_nao_da_folga_a_mais_nem_junta_folgas():
    """Cliente novo, só com a planilha de pessoas: 2 folgas por semana e nunca o setor inteiro no mesmo dia."""
    ps = pessoas(4)
    dias, cel, v = rodar(ps)
    assert not erros(v)
    for p in ps:
        for k in range(0, len(dias), 7):
            assert sum(cel[p["id"]][d] == "F" for d in dias[k:k + 7]) == 2
    assert all(sum(cel[p["id"]][d] == "F" for p in ps) <= 2 for d in dias)


def turno(texto, intervalo=60):
    e = cadastro.ler_escala(texto, REGRAS)
    return {"nome": texto, "intervalo_min": intervalo, **e}


def test_ler_tipo_de_escala():
    le = lambda t: cadastro.ler_escala(t, REGRAS)
    assert (le("12x36 07:00-19:00")["regime"], le("escala 12 x 36 das 7h às 19h")["regime"], le("19:00-07:00 12x36")["ciclico"]) == ("12x36", "12x36", False)
    assert le("4x3 08:00-18:00")["ciclico"] and le("4x3 08:00-18:00")["regime"] == "4x3"
    assert le("5x2 08:00-16:20")["regime"] is None and le("5x2 08:00-16:20")["ciclico"]
    assert le("5x2 Seg-sex 08:00-17:00") == le("Seg-sex 08:00-17:00")
    for ruim, porque in {"6x1 08:00-16:20": "folgas por semana", "5x1 08:00-16:20": "folgas por semana", "12x36": "sem horário", "12x36 08:00-17:00": "12 horas",
                         "4x3 Seg-sex 08:00-17:00": "4 dias", "4x2 Seg-sex 08:00-17:00": "dias da semana", "12x30 07:00-19:00": "dias inteiros", "24x72 08:00-18:00": "24 horas"}.items():
        with pytest.raises(ValueError, match=porque):
            le(ruim)
    assert cadastro.ler_escala("6x1 08:00-16:20", {**REGRAS, "folgas_semana": 1})["regime"] == "6x1"


@pytest.mark.parametrize("tipo,horario,n,por_dia", [("24x48", "08:00-08:00", 3, 1), ("24x72", "08:00-08:00", 4, 1), ("4x2", "08:00-16:20", 6, 4), ("4x4", "07:00-19:00", 4, 2)])
def test_ciclos_se_revezam_e_nao_quebram(tipo, horario, n, por_dia):
    dias, cel, v = rodar(pessoas(n, turno=turno(f"{tipo} {horario}"), sexo="M"))
    a, volta = escala.ciclo({"turno": {"regime": tipo}})
    for c in cel.values():
        assert all(c[x] == c[y] for x, y in zip(dias, dias[volta:]))
        assert sum(c[d] == "T" for d in dias[:volta]) == a
    assert all(sum(c[d] == "T" for c in cel.values()) == por_dia for d in dias)
    assert not erros(v, "repouso semanal") and not erros(v, "descanso entre plantões") and not erros(v, "interjornada")
    # 24x48 dá 56h por semana: passa do limite. 24x72 com 1h de intervalo dá 42h.
    assert bool(erros(v, "média de horas")) == (tipo == "24x48")
    assert any(p["regra"] == "plantão de 24h" for p in v["problemas"]) == tipo.startswith("24")


def test_folga_do_ciclo_em_feriado_fechado_continua_folga():
    dia = dt.date(2027, 1, 25)
    _, cel, v = rodar(pessoas(8, turno=turno("5x3 08:00-16:20"), sexo="M"), feriado=[dia], fechado=[dia])
    assert sorted(c[dia] for c in cel.values()) == ["F"] * 3 + ["L"] * 5
    assert not erros(v, "repouso semanal")


def test_4x3_da_tres_folgas_e_convive_com_5x2():
    _, _, v = rodar(pessoas(4, turno=turno("4x3 08:00-17:00")) + pessoas(4, setor="Caixa"))
    assert not erros(v)
    assert all(12 <= r["folgas"] <= 15 for k, r in v["resumo"].items() if k.startswith("Produção"))
    assert all(r["folgas"] <= 11 for k, r in v["resumo"].items() if k.startswith("Caixa"))


def test_ciclo_continua_do_mes_anterior():
    p = pessoas(1, turno=turno("4x2 08:00-16:20"))[0]
    ini = dt.date(2027, 1, 29)  # volta que começa em 29/01: trabalha 29 a 01/02, folga 02 e 03
    antes = {dt.date(2027, 1, d): "T" if (dt.date(2027, 1, d) - ini).days % 6 < 4 else "F" for d in range(1, 32)}
    antes[dt.date(2027, 1, 26)] = "F" if antes[dt.date(2027, 1, 26)] == "T" else "T"  # uma troca não perde o ciclo
    p["ancora"] = escala.continuar_ciclo(p, antes)
    _, cel, _ = rodar([p], mes=2)
    assert "".join(cel[p["id"]][dt.date(2027, 2, d)] for d in range(1, 10)) == "TFFTTTTFF"
    cinco_dois = {d: "F" if d.weekday() in (1, 2) else "T" for d in antes}
    assert escala.continuar_ciclo(pessoas(1, turno=turno("24x72 08:00-08:00"))[0], cinco_dois) is None


def test_unidade_que_fecha_um_dia_ainda_escolhe_a_outra_folga():
    t = cadastro.aplicar_folga_fixa(turno("Seg-dom 08:00-16:20"), [6], 2)
    dias, cel, v = rodar(pessoas(4, turno=t))
    assert t["ciclico"] and not erros(v)
    assert all(c[d] == "F" for c in cel.values() for d in dias if d.weekday() == 6)
    assert not cadastro.aplicar_folga_fixa(turno("Seg-dom 08:00-16:20"), [5, 6], 2)["ciclico"]
    # no plantão, o dia fechado sai da conta e o ciclo segue
    dias, cel, _ = rodar(pessoas(2, turno=cadastro.aplicar_folga_fixa(turno("12x36 07:00-19:00"), [6], 2)))
    assert all(c[d] == "F" for c in cel.values() for d in dias if d.weekday() == 6)


# ------------------------------------------------------------------ turnos do dia e rodízio de horário
PARTES = [{"id": "m", "nome": "Manhã", "inicio": "06:00", "fim": "14:00"}, {"id": "t", "nome": "Tarde", "inicio": "14:00", "fim": "22:00"},
          {"id": "n", "nome": "Noite", "inicio": "22:00", "fim": "06:00"}]
GIRO = "Seg-dom 06:00-14:00 > 14:00-22:00 > 22:00-06:00"


def test_ler_rodizio_de_horario():
    e = turno(GIRO + " a cada 2 semanas")
    assert e["rodizio"] == {"horarios": [["06:00", "14:00"], ["14:00", "22:00"], ["22:00", "06:00"]], "semanas": 2} and e["ciclico"]
    assert turno("Seg-sex 08:00-17:00")["rodizio"] is None
    seg = dt.date(2027, 1, 4)
    hs = [cadastro.horario(e, seg + dt.timedelta(weeks=k))[0] for k in range(7)]
    assert len(set(hs)) == 3 and hs[0] == hs[6] and all(cadastro.horario(e, seg + dt.timedelta(days=k)) == cadastro.horario(e, seg) for k in range(7))
    assert cadastro.turmas(GIRO)[1] == "Seg-dom 14:00-22:00 > 22:00-06:00 > 06:00-14:00"
    for ruim, porque in {"12x36 07:00-19:00 > 19:00-07:00": "não se reveza", "Seg-qui 08:00-18:00, sex 08:00-17:00 > 14:00-22:00": "mesmo horário",
                         "Seg-dom 06:00-14:00 > tarde": "não reconhecido", "Seg-dom 06:00-14:00 > 14:00-22:00 a cada 99 semanas": "1 a 12"}.items():
        with pytest.raises(ValueError, match=porque):
            turno(ruim)


def test_quem_cobre_cada_parte_do_dia():
    seg = dt.date(2027, 1, 4)
    madrugada = {"id": "x", "nome": "Madrugada", "inicio": "00:00", "fim": "06:00"}
    cobre = lambda texto, parte: escala.cobre(turno(texto), seg, parte)
    assert [cobre("Seg-dom 06:00-14:00", p) for p in PARTES] == [[0], [], []]
    assert [cobre("Seg-dom 09:00-17:20", p) for p in PARTES] == [[0], [], []]   # 3h20 da tarde é menos da metade
    assert [cobre("Seg-dom 07:00-19:00", p) for p in PARTES] == [[0], [0], []]
    assert cobre("Seg-dom 22:00-06:00", PARTES[2]) == [0] and cobre("Seg-dom 22:00-06:00", madrugada) == [1]
    assert cobre("Seg-dom 00:00-08:00", PARTES[2]) == [-1]
    assert cobre("Ter 06:00-14:00", PARTES[0]) == []


def test_minimo_por_turno_e_rodizio_com_descanso():
    partes = [{**p, "minimo": {"Produção": 1}} for p in PARTES]
    ps = [dict(p, turno=turno(cadastro.turmas(GIRO)[k % 3])) for k, p in enumerate(pessoas(9, sexo="M"))]
    for mes in (1, 2):
        dias = escala.horizonte(2027, mes)
        inf = info(dias)
        r = escala.gerar(ps, dias, inf, {}, {}, REGRAS, partes=partes, segundos=30)
        md = [d for d in dias if d.month == mes]
        v = escala.validar(ps, dias, md, r["celulas"], inf, {}, {}, REGRAS, partes=partes)
        assert not erros(v), erros(v)[:3]
        assert all(x["escalados"] >= 1 for dia in v["cobertura"]["Produção"].values() for x in dia["turnos"].values())
    # sem gente à noite, o déficit aparece, mesmo com o total do dia certo
    ps = pessoas(6, turno=turno("Seg-dom 06:00-14:00"))
    r = escala.gerar(ps, dias, inf, {}, {"Produção": 2}, REGRAS, partes=partes, segundos=30)
    v = escala.validar(ps, dias, md, r["celulas"], inf, {}, {"Produção": 2}, REGRAS, partes=partes)
    assert not erros(v, "cobertura mínima") and len(erros(v, "mínimo do turno")) == 2 * len(md) - 0
    assert escala.deficit(v)["Produção"]["dias_abaixo_do_minimo"] == len(md)


def test_troca_de_horario_sem_descanso_e_apontada():
    p = pessoas(1, turno=turno("Seg-dom 14:00-22:00 > 06:00-14:00"))[0]
    dias = escala.horizonte(2027, 1)
    cel = {p["id"]: {d: "T" for d in dias}}
    v = escala.validar([p], dias, [d for d in dias if d.month == 1], cel, info(dias), {}, {}, REGRAS)
    trocas = erros(v, "interjornada")
    assert trocas and all(dt.date.fromisoformat(x["data"]).weekday() == 0 for x in trocas) and "8h de descanso" in trocas[0]["mensagem"]


def test_homonimas_tem_problemas_separados():
    """Duas pessoas com o mesmo nome: o problema de uma não aparece na outra."""
    ps = pessoas(2, nome="Ana Paula")
    dias = escala.horizonte(2027, 1)
    cel = {p["id"]: {d: "T" if p is ps[0] or d.weekday() < 5 else "F" for d in dias} for p in ps}
    v = escala.validar(ps, dias, [d for d in dias if d.month == 1], cel, info(dias), {}, {}, REGRAS)
    assert {p["id"] for p in erros(v)} == {ps[0]["id"]} and {p["pessoa"] for p in erros(v)} == {"Ana Paula"}
