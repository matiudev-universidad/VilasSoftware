"""
Reglas de negocio puras (sin base de datos). Portadas de prototipo_vilas/js/store.js.
"""
import math
import re

from .errores import ErrorNegocio

# ---------------- Roles y permisos (RBAC) ----------------
PERMISOS = {
    "admin": ["ver", "registrarLectura", "corregirLectura", "registrarMantencion", "verInsumos", "crudEquipos",
              "gestionarAlertas", "reportes", "auditoria", "verDispositivos", "gestionarDispositivos", "restablecer",
              "verSolicitudes", "revisarSolicitudes", "gestionarOperadores", "verQR"],
    "encargada": ["ver", "registrarLectura", "corregirLectura", "registrarMantencion", "verInsumos", "crudEquipos",
                  "gestionarAlertas", "reportes", "verDispositivos", "verSolicitudes", "revisarSolicitudes",
                  "gestionarOperadores", "verQR"],
    # Ven las solicitudes de lectura por QR, pero no las aceptan, rechazan ni modifican.
    # La asistente puede ver e imprimir el adhesivo QR, no generar uno nuevo.
    "asistente": ["ver", "registrarLectura", "corregirLectura", "registrarMantencion", "verInsumos", "verSolicitudes", "verQR"],
    "practicante": ["ver", "verSolicitudes"],
}

# ---------------- Contraseñas ----------------
PASS_MIN = 12
MAX_INTENTOS = 5          # intentos fallidos antes del bloqueo
BLOQUEO_MINUTOS = 5       # duración del bloqueo temporal

# ---------------- Verificación en dos pasos (código al correo) ----------------
CODIGO_DIGITOS = 6
CODIGO_VIGENCIA_MINUTOS = 5   # el código vence a los 5 minutos
CODIGO_MAX_INTENTOS = 5       # códigos incorrectos antes de anularlo (hay que volver a ingresar la contraseña)
CODIGO_REENVIO_SEGUNDOS = 30  # espera antes de pedir otro código


# ---------------- Lectura por QR (operadores sin cuenta) ----------------
FOTO_MAX_MB = 8               # tamaño máximo de la foto del horómetro
# Avance máximo posible por hora transcurrida entre la lectura anterior y la nueva
AVANCE_MAX_POR_HORA = {"h": 1.0, "km": 120.0}
AVANCE_TOLERANCIA = {"h": 1.0, "km": 20.0}   # margen por redondeos del operador


def normalizar_rut(texto):
    """'12.345.678-k' → '12345678-K' (o None si no tiene forma de RUT)."""
    limpio = re.sub(r"[^0-9kK]", "", str(texto or "")).upper()
    if len(limpio) < 2 or not limpio[:-1].isdigit():
        return None
    return f"{int(limpio[:-1])}-{limpio[-1]}"


def digito_verificador(cuerpo):
    """Dígito verificador del RUT chileno (módulo 11)."""
    suma, factor = 0, 2
    for d in reversed(str(cuerpo)):
        suma += int(d) * factor
        factor = 2 if factor == 7 else factor + 1
    resto = 11 - suma % 11
    return "0" if resto == 11 else "K" if resto == 10 else str(resto)


def rut_valido(rut):
    """rut normalizado ('12345678-5') con dígito verificador correcto."""
    if not rut or "-" not in rut:
        return False
    cuerpo, dv = rut.split("-")
    return cuerpo.isdigit() and 1_000_000 <= int(cuerpo) <= 99_999_999 and digito_verificador(cuerpo) == dv


def avance_maximo(unidad, horas_transcurridas):
    """Cuánto puede haber avanzado el horómetro/odómetro en ese tiempo (con tolerancia)."""
    return max(0.0, horas_transcurridas) * AVANCE_MAX_POR_HORA.get(unidad, 1.0) + AVANCE_TOLERANCIA.get(unidad, 1.0)


def validar_password(p):
    """Política: mínimo 12 caracteres y al menos un carácter especial."""
    if not p or len(p) < PASS_MIN:
        raise ErrorNegocio(f"La contraseña debe tener al menos {PASS_MIN} caracteres.")
    if not re.search(r"[^A-Za-z0-9]", p):
        raise ErrorNegocio("La contraseña debe incluir al menos un carácter especial (ej: # $ % & * !).")


# ---------------- Semáforo de mantención ----------------
def hito_mantencion(eq):
    """Las mantenciones corresponden a hitos fijos (250, 500, 750… h). Una mantención hecha con
    atraso (o hasta 'aviso' antes) cuenta para su hito; la siguiente queda en el hito que sigue.
    Ej. VR005: mantención de 3.000 h hecha a las 3.157 h → programada a las 3.250 h."""
    return math.floor((eq.ultima_mantencion + (eq.aviso or 0)) / eq.intervalo) * eq.intervalo


PAUTAS_H = [2000, 1000, 500, 250]


def pauta_de_hito(eq, hito):
    """Pauta que corresponde a un hito (3.000 h → Preventiva 1000 h · 3.250 h → Preventiva 250 h)."""
    if eq.unidad == "km":
        return eq.intervalo
    return next((p for p in PAUTAS_H if p >= eq.intervalo and hito % p == 0), eq.intervalo)


def estado_equipo(eq, tiene_incidencia=False, sin_lectura=False):
    """Semáforo de 5 estados, excluyentes entre sí (cada equipo está en uno solo):
    verde Operativa · amarillo Por vencer (dentro del aviso) · naranja Crítica (mitad del aviso o menos)
    · rojo Vencida · gris Sin lectura (nunca se registró una lectura o la última es inconsistente)."""
    hito = hito_mantencion(eq)
    proxima = hito + eq.intervalo
    restante = proxima - eq.horometro
    usado = eq.horometro - hito
    color, texto = "verde", "Operativa"
    if restante <= 0:
        color, texto = "rojo", "Vencida"
    elif restante <= eq.aviso / 2:
        color, texto = "naranja", "Crítica"
    elif restante <= eq.aviso:
        color, texto = "amarillo", "Por vencer"
    if tiene_incidencia:
        color, texto = "gris", "Lectura inconsistente"
    elif sin_lectura:
        color, texto = "gris", "Sin lectura"
    return {
        "hito": hito, "proxima": proxima, "restante": restante, "usado": usado,
        "color": color, "texto": texto,
        "progreso": min(100, max(0, round(usado / eq.intervalo * 100))),
        "pauta": pauta_de_hito(eq, proxima),
    }


def programada_para(valor_anterior, intervalo, aviso):
    """Lectura a la que tocaba la siguiente mantención, sabiendo la lectura de la anterior
    (misma regla que el semáforo: hito de la anterior + intervalo)."""
    return math.floor((valor_anterior + (aviso or 0)) / intervalo) * intervalo + intervalo


def clase_mantencion(valor, programada):
    """Preventiva si se hizo antes de pasar la lectura programada (o justo en ella);
    Correctiva si se hizo después (ej. programada 15.000 h, hecha a las 15.023 h → Correctiva)."""
    return "Correctiva" if programada is not None and valor > programada else "Preventiva"


def tipo_con_clase(tipo, clase):
    """'Preventiva 1.000 h' + Correctiva → 'Correctiva 1.000 h' (se conserva la pauta aplicada)."""
    tipo = (tipo or "").strip()
    resto = re.sub(r"^(preventiva|correctiva)\b\s*", "", tipo, flags=re.I)
    resto = re.sub(r"\d{4,}", lambda m: fmt(int(m.group())), resto)  # 1000 h → 1.000 h
    return f"{clase} {resto}".strip()


def programadas_del_historial(valores, intervalo, aviso):
    """Lectura programada de cada mantención de un equipo (valores ordenados de menor a mayor).
    La primera del historial no tiene anterior: se toma el hito más cercano (6.997 h → 7.000 h)."""
    programadas, anterior = [], None
    for v in valores:
        if anterior is None:
            programadas.append(max(intervalo, math.floor(v / intervalo + 0.5) * intervalo))
        else:
            programadas.append(programada_para(anterior, intervalo, aviso))
        anterior = v
    return programadas


# ---------------- Stock de insumos ----------------
# Stock completo de referencia cuando un insumo no tiene uno propio. Los litros llevan mucho más
# que las unidades: un motor grande ocupa decenas de litros de aceite en una sola mantención.
STOCK_COMPLETO_POR_UNIDAD = {"L": 200, "un": 10}
STOCK_COMPLETO_DEFECTO = 10
FRACCION_CRITICA = 1 / 3  # consumido más de 1/3 del stock completo → Stock crítico


def stock_completo(insumo):
    return insumo.stock_completo or STOCK_COMPLETO_POR_UNIDAD.get(insumo.unidad, STOCK_COMPLETO_DEFECTO)


def estado_insumo(insumo):
    """Sin stock (0) · Stock crítico (se consumió más de 1/3: de 100 quedan 65) · Disponible."""
    if insumo.stock <= 0:
        return "rojo", "Sin stock"
    completo = stock_completo(insumo)
    if completo - insumo.stock > completo * FRACCION_CRITICA:
        return "naranja", "Stock crítico"
    return "verde", "Disponible"


# ---------------- Aviso anticipado ----------------
TIPOS_TRANSPORTE = ["Camión", "Camión pluma", "Camión tolva", "Camión aljibe", "Camión combustible",
                    "Camión lubricador", "Tracto camión", "Cama baja", "Rampla"]


def aviso_para(unidad, tipo, categoria):
    """50 h maquinaria · 300 km camionetas · 1.000 km transporte (camiones, camas bajas, ramplas)."""
    if unidad != "km":
        return categoria.aviso
    return 1000 if tipo in TIPOS_TRANSPORTE else 300


# ---------------- Telemetría ----------------
AUTO_SEGUNDOS = 5 * 60       # sincronización automática cada 5 minutos
COOLDOWN_SEGUNDOS = 2 * 60   # espera entre sincronizaciones manuales


def es_gps(dispositivo):
    return bool(dispositivo) and dispositivo.device_id.startswith("GPS-")


def origen_de(dispositivo):
    return "GPS" if es_gps(dispositivo) else "ESP32"


def fmt(n):
    """Número con separador de miles chileno: 3157 → '3.157'."""
    n = float(n)
    entero = int(n) if n.is_integer() else n
    texto = f"{entero:,}".replace(",", "X").replace(".", ",").replace("X", ".")
    return texto
