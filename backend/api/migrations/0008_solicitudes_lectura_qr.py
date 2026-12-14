# Lectura por QR: token del adhesivo, operadores autorizados y solicitudes de lectura

import api.models
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def llenar_tokens(apps, schema_editor):
    Equipo = apps.get_model("api", "Equipo")
    for eq in Equipo.objects.all():
        eq.qr_token = api.models.nuevo_token_qr()
        eq.save(update_fields=["qr_token"])


class Migration(migrations.Migration):

    dependencies = [
        ("api", "0007_clasificar_historial"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="Operador",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        auto_created=True,
                        primary_key=True,
                        serialize=False,
                        verbose_name="ID",
                    ),
                ),
                (
                    "rut",
                    models.CharField(
                        help_text="Sin puntos y con guion: 12345678-9",
                        max_length=12,
                        unique=True,
                    ),
                ),
                ("nombre", models.CharField(max_length=120)),
                ("activo", models.BooleanField(default=True)),
                ("creado", models.DateTimeField(auto_now_add=True)),
            ],
            options={
                "verbose_name_plural": "operadores",
                "ordering": ["nombre"],
            },
        ),
        migrations.CreateModel(
            name="SolicitudLectura",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        auto_created=True,
                        primary_key=True,
                        serialize=False,
                        verbose_name="ID",
                    ),
                ),
                ("valor", models.FloatField(help_text="Lo que declaró el operador")),
                (
                    "valor_anterior",
                    models.FloatField(
                        help_text="Horómetro del sistema al momento del envío"
                    ),
                ),
                ("foto", models.FileField(upload_to=api.models.ruta_foto)),
                (
                    "fecha",
                    models.DateTimeField(
                        help_text="Momento del envío (será la fecha de la lectura)"
                    ),
                ),
                ("ip", models.GenericIPAddressField(blank=True, null=True)),
                (
                    "con_telemetria",
                    models.BooleanField(
                        default=False,
                        help_text="El equipo tenía un dispositivo vinculado al enviar",
                    ),
                ),
                (
                    "estado",
                    models.CharField(
                        choices=[
                            ("pendiente", "Pendiente"),
                            ("aceptada", "Aceptada"),
                            ("rechazada", "Rechazada"),
                        ],
                        default="pendiente",
                        max_length=10,
                    ),
                ),
                (
                    "valor_aprobado",
                    models.FloatField(
                        blank=True,
                        help_text="Valor registrado (puede diferir si se modificó)",
                        null=True,
                    ),
                ),
                (
                    "motivo",
                    models.TextField(
                        blank=True,
                        help_text="Motivo del rechazo, de la modificación o de la corrección",
                    ),
                ),
                ("fecha_revision", models.DateTimeField(blank=True, null=True)),
            ],
            options={
                "verbose_name": "solicitud de lectura",
                "verbose_name_plural": "solicitudes de lectura",
                "ordering": ["-fecha", "-id"],
            },
        ),
        migrations.RemoveConstraint(
            model_name="lectura",
            name="lectura_origen_coherente",
        ),
        migrations.RemoveConstraint(
            model_name="lectura",
            name="lectura_correccion_con_motivo",
        ),
        # Token único por equipo: se agrega vacío, se llena uno por uno y recién después se exige único
        migrations.AddField(
            model_name="equipo",
            name="qr_token",
            field=models.CharField(max_length=32, null=True),
        ),
        migrations.RunPython(llenar_tokens, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="equipo",
            name="qr_token",
            field=models.CharField(
                default=api.models.nuevo_token_qr,
                help_text="Va en la URL del adhesivo QR. Se regenera si el adhesivo se pierde o se filtra.",
                max_length=32,
                unique=True,
            ),
        ),
        migrations.AlterField(
            model_name="lectura",
            name="origen",
            field=models.CharField(
                choices=[
                    ("manual", "Manual"),
                    ("ESP32", "ESP32"),
                    ("GPS", "GPS"),
                    ("QR", "QR (operador)"),
                ],
                default="manual",
                max_length=10,
            ),
        ),
        migrations.AddConstraint(
            model_name="lectura",
            constraint=models.CheckConstraint(
                condition=models.Q(
                    models.Q(("dispositivo__isnull", True), ("origen", "manual")),
                    models.Q(
                        ("dispositivo__isnull", True),
                        ("origen", "QR"),
                        ("registrado_por__isnull", False),
                    ),
                    models.Q(
                        ("origen__in", ["ESP32", "GPS"]),
                        ("dispositivo__isnull", False),
                        ("registrado_por__isnull", True),
                    ),
                    _connector="OR",
                ),
                name="lectura_origen_coherente_v2",
            ),
        ),
        migrations.AddConstraint(
            model_name="lectura",
            constraint=models.CheckConstraint(
                condition=models.Q(
                    ("es_correccion", False),
                    models.Q(("motivo", ""), _negated=True),
                    ("origen__in", ["ESP32", "GPS"]),
                    _connector="OR",
                ),
                name="lectura_correccion_con_motivo_v2",
            ),
        ),
        migrations.AddField(
            model_name="solicitudlectura",
            name="equipo",
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.CASCADE,
                related_name="solicitudes",
                to="api.equipo",
            ),
        ),
        migrations.AddField(
            model_name="solicitudlectura",
            name="lectura",
            field=models.OneToOneField(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="solicitud",
                to="api.lectura",
            ),
        ),
        migrations.AddField(
            model_name="solicitudlectura",
            name="operador",
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.PROTECT,
                related_name="solicitudes",
                to="api.operador",
            ),
        ),
        migrations.AddField(
            model_name="solicitudlectura",
            name="revisado_por",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name="solicitudes_revisadas",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddIndex(
            model_name="solicitudlectura",
            index=models.Index(
                fields=["estado", "-fecha"], name="solicitud_estado_fecha_idx"
            ),
        ),
        migrations.AddConstraint(
            model_name="solicitudlectura",
            constraint=models.CheckConstraint(
                condition=models.Q(("valor__gte", 0)),
                name="solicitud_valor_no_negativo",
            ),
        ),
        migrations.AddConstraint(
            model_name="solicitudlectura",
            constraint=models.CheckConstraint(
                condition=models.Q(
                    models.Q(("estado", "rechazada"), _negated=True),
                    models.Q(("motivo", ""), _negated=True),
                    _connector="OR",
                ),
                name="solicitud_rechazo_con_motivo",
            ),
        ),
    ]
