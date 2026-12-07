"""
Clasificación del historial de mantenciones en Preventiva / Correctiva.

Para cada equipo se recorren sus mantenciones de menor a mayor lectura: la lectura programada de cada
una sale de la anterior (reglas.programadas_del_historial). Si se hizo pasada de esa lectura es Correctiva.
Lo usan la carga inicial (cargar_datos) y la migración 0007 (corrige una base que ya tenía datos).
"""
import re
from collections import defaultdict

from ..reglas import aviso_para, clase_mantencion, programadas_del_historial, tipo_con_clase

CON_PAUTA = re.compile(r"^(preventiva|correctiva)\s+\d", re.I)  # "Preventiva 250 h" (no una "Correctiva" suelta)


def clasificar_historial(Mantencion):
    """Recibe el modelo Mantencion (el actual o el histórico de una migración) y actualiza programada y tipo."""
    por_equipo = defaultdict(list)
    for m in Mantencion.objects.select_related("equipo__categoria").order_by("equipo_id", "valor", "fecha", "id"):
        por_equipo[m.equipo_id].append(m)

    cambiadas = []
    for lista in por_equipo.values():
        eq = lista[0].equipo
        aviso = aviso_para(eq.unidad, eq.tipo, eq.categoria)
        for m, programada in zip(lista, programadas_del_historial([m.valor for m in lista], eq.intervalo, aviso)):
            m.programada = programada
            if CON_PAUTA.match(m.tipo or ""):
                m.tipo = tipo_con_clase(m.tipo, clase_mantencion(m.valor, programada))
            cambiadas.append(m)
    Mantencion.objects.bulk_update(cambiadas, ["programada", "tipo"], batch_size=500)
    return len(cambiadas)
