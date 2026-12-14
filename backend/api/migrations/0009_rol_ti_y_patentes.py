# El administrador pasa a ser también TI: se elimina el rol "ti" y su cuenta.
# Además, carga masiva de patentes simuladas para los equipos que no tenían.
from django.db import migrations, models

from api.datos.patentes import asignar_patentes

CORREO_TI = "ti@vilasmotors.cl"


def eliminar_rol_ti(apps, schema_editor):
    User = apps.get_model("auth", "User")
    Perfil = apps.get_model("api", "Perfil")
    Auditoria = apps.get_model("api", "Auditoria")
    Lectura = apps.get_model("api", "Lectura")
    Mantencion = apps.get_model("api", "Mantencion")
    GestionAlerta = apps.get_model("api", "GestionAlerta")
    SolicitudLectura = apps.get_model("api", "SolicitudLectura")

    cuenta = User.objects.filter(username=CORREO_TI).first()
    if cuenta:
        nombre = f"{cuenta.first_name} {cuenta.last_name}".strip() or cuenta.username
        # La auditoría se conserva: queda sin usuario, pero con el nombre en el detalle
        for a in Auditoria.objects.filter(usuario=cuenta):
            a.usuario = None
            a.detalle = f"{a.detalle} · Realizado por {nombre} (cuenta TI eliminada)"
            a.save(update_fields=["usuario", "detalle"])
        Lectura.objects.filter(registrado_por=cuenta).update(registrado_por=None)
        Mantencion.objects.filter(registrado_por=cuenta).update(registrado_por=None)
        SolicitudLectura.objects.filter(revisado_por=cuenta).update(revisado_por=None)
        GestionAlerta.objects.filter(usuario=cuenta).delete()
        cuenta.delete()
    # Cualquier otra cuenta con rol TI pasa a administrador (el administrador es TI)
    Perfil.objects.filter(rol="ti").update(rol="admin")


def patentes(apps, schema_editor):
    asignar_patentes(apps.get_model("api", "Equipo"))


class Migration(migrations.Migration):

    dependencies = [
        ("api", "0008_solicitudes_lectura_qr"),
    ]

    operations = [
        migrations.RunPython(eliminar_rol_ti, migrations.RunPython.noop),
        migrations.RunPython(patentes, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="perfil",
            name="rol",
            field=models.CharField(
                choices=[
                    ("admin", "Administrador del sistema (TI)"),
                    ("encargada", "Encargada de Planificación"),
                    ("asistente", "Asistente de Planificación"),
                    ("practicante", "Practicante (solo lectura)"),
                ],
                default="practicante",
                max_length=20,
            ),
        ),
    ]
