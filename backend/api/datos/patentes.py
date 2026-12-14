"""
Patentes simuladas para los equipos que no tienen una (carga masiva).
Formato chileno vigente: 4 consonantes + 2 dígitos (ej. RCSZ-64). Sin vocales ni las letras
M, N, Ñ y Q, igual que las patentes reales. Se generan siempre iguales (semilla fija),
sin repetirse y sin chocar con las patentes reales que ya existen.
"""
import random

LETRAS = "BCDFGHJKLPRSTVWXYZ"
SIN_PATENTE = ("", "—", "-")


def generar(usadas, rng):
    while True:
        p = "".join(rng.choice(LETRAS) for _ in range(4)) + f"-{rng.randint(10, 99)}"
        if p not in usadas:
            usadas.add(p)
            return p


def asignar_patentes(Equipo):
    """Equipo: el modelo (sirve también el de una migración). Devuelve cuántas asignó."""
    rng = random.Random(2026)
    usadas = set(Equipo.objects.exclude(patente__in=SIN_PATENTE).values_list("patente", flat=True))
    sin = list(Equipo.objects.filter(patente__in=SIN_PATENTE).order_by("id"))
    for eq in sin:
        eq.patente = generar(usadas, rng)
    Equipo.objects.bulk_update(sin, ["patente"])
    return len(sin)
