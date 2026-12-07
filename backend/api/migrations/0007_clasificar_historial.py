"""Datos: lectura programada y Preventiva/Correctiva de las mantenciones existentes,
y el stock completo de los insumos de la semilla (los demás usan el valor por defecto de su unidad)."""
from django.db import migrations


def adelante(apps, schema_editor):
    from api.datos.historial import clasificar_historial
    from api.datos.semilla import INSUMOS

    clasificar_historial(apps.get_model("api", "Mantencion"))
    Insumo = apps.get_model("api", "Insumo")
    for i in INSUMOS:
        Insumo.objects.filter(pk=i["codigo"], stock_completo__isnull=True).update(stock_completo=i["stock_completo"])


class Migration(migrations.Migration):
    dependencies = [("api", "0006_stock_completo_programada_recuperar")]
    operations = [migrations.RunPython(adelante, migrations.RunPython.noop)]
