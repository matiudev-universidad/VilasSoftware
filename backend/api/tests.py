from django.test import TestCase


class HealthTests(TestCase):
    def test_health(self):
        response = self.client.get("/api/health/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "ok")


from types import SimpleNamespace

from django.core.management import call_command

from .reglas import clase_mantencion, estado_insumo, programadas_del_historial, tipo_con_clase


class ReglasTests(TestCase):
    def test_preventiva_o_correctiva(self):
        # Programada 15.000 h: hecha a las 15.023 h → Correctiva; a las 6.997 h de 7.000 h → Preventiva
        self.assertEqual(clase_mantencion(15023, 15000), "Correctiva")
        self.assertEqual(clase_mantencion(6997, 7000), "Preventiva")
        self.assertEqual(clase_mantencion(7000, 7000), "Preventiva")
        self.assertEqual(tipo_con_clase("Preventiva 1000 h", "Correctiva"), "Correctiva 1.000 h")
        self.assertEqual(programadas_del_historial([828, 1083], 250, 50), [750, 1000])

    def test_estado_insumo(self):
        ins = lambda stock, completo, unidad="un": SimpleNamespace(stock=stock, stock_completo=completo, unidad=unidad)
        self.assertEqual(estado_insumo(ins(0, 100))[1], "Sin stock")
        self.assertEqual(estado_insumo(ins(65, 100))[1], "Stock crítico")  # se consumió más de 1/3
        self.assertEqual(estado_insumo(ins(67, 100))[1], "Disponible")
        self.assertEqual(estado_insumo(ins(40, 60))[1], "Disponible")  # justo 1/3 consumido
        # Sin stock completo propio: 200 L por defecto para litros, 10 para unidades
        self.assertEqual(estado_insumo(ins(66, None, "L"))[1], "Stock crítico")
        self.assertEqual(estado_insumo(ins(8, None, "un"))[1], "Disponible")


class ConDatosTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("cargar_datos", verbosity=0)

    def entrar(self):
        from django.contrib.auth import get_user_model

        self.client.force_login(get_user_model().objects.get(perfil__rol="admin"))

    def test_alertas_cuadran(self):
        self.entrar()
        alertas = self.client.get("/api/alertas/").json()
        from .models import Equipo

        self.assertEqual(len(alertas), Equipo.objects.filter(activo=True).count())
        niveles = {a["nivel"] for a in alertas}
        self.assertLessEqual(niveles, {"verde", "amarillo", "naranja", "rojo", "gris"})

    def test_historial_clasificado(self):
        from .models import Mantencion

        m = Mantencion.objects.get(equipo__codigo="VR176", valor=15023)
        self.assertEqual((m.tipo, m.programada), ("Correctiva 1.000 h", 15000))
        self.assertTrue(Mantencion.objects.get(equipo__codigo="VG011", valor=6997).tipo.startswith("Preventiva"))

    def test_recuperar_password(self):
        from django.contrib.auth import get_user_model

        email = get_user_model().objects.get(perfil__rol="admin").email
        r = self.client.post("/api/auth/recuperar/", {"email": email}, content_type="application/json")
        self.assertEqual(r.status_code, 200)
        codigo = r.json()["codigoSimulado"]
        # Sin validar el código no se puede cambiar
        r = self.client.post("/api/auth/recuperar/cambiar/", {"nueva": "NuevaClave#2026", "repetir": "NuevaClave#2026"},
                             content_type="application/json")
        self.assertEqual(r.status_code, 409)
        malo = "000000" if codigo != "000000" else "111111"
        r = self.client.post("/api/auth/recuperar/verificar/", {"codigo": malo}, content_type="application/json")
        self.assertEqual(r.status_code, 400)
        r = self.client.post("/api/auth/recuperar/verificar/", {"codigo": codigo}, content_type="application/json")
        self.assertEqual(r.status_code, 200)
        r = self.client.post("/api/auth/recuperar/cambiar/", {"nueva": "NuevaClave#2026", "repetir": "NuevaClave#2026"},
                             content_type="application/json")
        self.assertEqual(r.status_code, 204)
        self.assertTrue(get_user_model().objects.get(email=email).check_password("NuevaClave#2026"))
        # No abre sesión y la autorización no se puede reutilizar
        self.assertNotIn("_auth_user_id", self.client.session)
        r = self.client.post("/api/auth/recuperar/cambiar/", {"nueva": "OtraClave#20266", "repetir": "OtraClave#20266"},
                             content_type="application/json")
        self.assertEqual(r.status_code, 409)

    def test_recuperar_correo_inexistente(self):
        r = self.client.post("/api/auth/recuperar/", {"email": "nadie@vilasmotors.cl"}, content_type="application/json")
        self.assertEqual(r.status_code, 400)

    def test_editar_stock_completo(self):
        self.entrar()
        r = self.client.put("/api/insumos/ACE-15W40/", {"stockCompleto": 90}, content_type="application/json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["estado"]["texto"], "Disponible")  # 66 de 90
        r = self.client.put("/api/insumos/ACE-15W40/", {"stockCompleto": "abc"}, content_type="application/json")
        self.assertEqual(r.status_code, 400)


# ---------------- Lectura por QR ----------------
import tempfile
from datetime import timedelta

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone

from .reglas import normalizar_rut, rut_valido

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64


class RutTests(TestCase):
    def test_rut(self):
        self.assertEqual(normalizar_rut("18.456.789-k"), "18456789-K")
        self.assertTrue(rut_valido("15234876-2"))
        self.assertFalse(rut_valido("15234876-3"))
        self.assertFalse(rut_valido(normalizar_rut("abc")))


@override_settings(MEDIA_ROOT=tempfile.mkdtemp(prefix="vilas-media-"))
class LecturaQRTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("cargar_datos", verbosity=0)

    def setUp(self):
        from .models import Dispositivo, Equipo

        cache.clear()
        # Equipo en horas, con lecturas y sin telemetría en línea
        en_linea = Dispositivo.objects.filter(estado="online").values_list("equipo_id", flat=True)
        self.eq = (Equipo.objects.filter(activo=True, unidad="h", lecturas__isnull=False)
                   .exclude(id__in=en_linea).distinct().first())
        # La última lectura fue hace 10 días (el operador puede informar hasta ~241 h más)
        ultima = self.eq.lecturas.order_by("-fecha", "-id").first()
        self.eq.lecturas.filter(fecha__gt=timezone.now() - timedelta(days=10)).exclude(pk=ultima.pk).delete()
        ultima.fecha = timezone.now() - timedelta(days=10)
        ultima.save()
        self.url = f"/api/qr/{self.eq.qr_token}/"

    def entrar(self, rol):
        from django.contrib.auth import get_user_model

        self.client.force_login(get_user_model().objects.get(perfil__rol=rol))

    def enviar(self, valor, rut="15.234.876-2"):
        foto = SimpleUploadedFile("h.jpg", JPEG, content_type="image/jpeg")
        return self.client.post(self.url + "lectura/", {"rut": rut, "valor": valor, "foto": foto})

    def test_formulario_publico(self):
        r = self.client.get(self.url).json()
        self.assertEqual(r["codigo"], self.eq.codigo)
        self.assertFalse(r["bloqueado"])
        self.assertEqual(self.client.get("/api/qr/no-existe/").status_code, 404)
        # El RUT autorizado muestra el nombre; los demás se rechazan
        self.assertEqual(self.client.post(self.url + "operador/", {"rut": "15234876-2"}).json()["nombre"], "Luis Contreras Araya")
        self.assertEqual(self.client.post(self.url + "operador/", {"rut": "15234876-3"}).status_code, 400)  # DV malo
        self.assertEqual(self.client.post(self.url + "operador/", {"rut": "16543210-K"}).status_code, 400)  # inactivo
        self.assertEqual(self.client.post(self.url + "operador/", {"rut": "11111111-1"}).status_code, 400)  # no autorizado

    def test_foto_obligatoria_y_de_imagen(self):
        r = self.client.post(self.url + "lectura/", {"rut": "15234876-2", "valor": 10})
        self.assertEqual(r.status_code, 400)
        falsa = SimpleUploadedFile("h.jpg", b"<html>no soy foto</html>", content_type="image/jpeg")
        r = self.client.post(self.url + "lectura/", {"rut": "15234876-2", "valor": 10, "foto": falsa})
        self.assertEqual(r.status_code, 400)

    def test_bloqueado_con_telemetria_en_linea(self):
        from .models import Dispositivo

        d = Dispositivo.objects.filter(estado="online").select_related("equipo").first()
        r = self.client.get(f"/api/qr/{d.equipo.qr_token}/").json()
        self.assertTrue(r["bloqueado"])

    def test_aceptar_registra_con_hora_del_operador(self):
        from .models import Equipo, Lectura

        nuevo = self.eq.horometro + 50
        sid = self.enviar(nuevo).json()["id"]
        self.assertEqual(Equipo.objects.get(pk=self.eq.pk).horometro, self.eq.horometro)  # sigue pendiente

        self.entrar("encargada")
        lista = self.client.get("/api/solicitudes/").json()
        self.assertEqual(lista[0]["rut"], "15234876-2")
        self.assertEqual(lista[0]["delta"], 50)
        self.assertEqual(self.client.get("/api/solicitudes/pendientes/").json()["pendientes"], 1)
        self.assertEqual(self.client.get(f"/api/solicitudes/{sid}/foto/").status_code, 200)

        r = self.client.post(f"/api/solicitudes/{sid}/aceptar/", {}, content_type="application/json").json()
        self.assertTrue(r["ok"])
        self.assertEqual(Equipo.objects.get(pk=self.eq.pk).horometro, nuevo)
        l = Lectura.objects.filter(equipo=self.eq).order_by("-fecha", "-id").first()
        self.assertEqual(l.origen, "QR")
        self.assertEqual(l.solicitud.id, sid)
        self.assertEqual(l.fecha, l.solicitud.fecha)
        # No se puede revisar dos veces
        r = self.client.post(f"/api/solicitudes/{sid}/aceptar/", {}, content_type="application/json")
        self.assertEqual(r.status_code, 400)

    def test_avance_imposible_no_se_registra(self):
        from .models import Equipo

        sid = self.enviar(self.eq.horometro + 5000).json()["id"]  # 5.000 h en 10 días
        self.entrar("encargada")
        r = self.client.post(f"/api/solicitudes/{sid}/aceptar/", {}, content_type="application/json").json()
        self.assertTrue(r["incoherente"])
        self.assertEqual(Equipo.objects.get(pk=self.eq.pk).horometro, self.eq.horometro)
        # Modificar el valor exige motivo; con motivo y un valor coherente se registra
        url = f"/api/solicitudes/{sid}/aceptar/"
        r = self.client.post(url, {"valor": self.eq.horometro + 100}, content_type="application/json").json()
        self.assertTrue(r["requiereMotivo"])
        r = self.client.post(url, {"valor": self.eq.horometro + 100, "motivo": "La foto muestra otro valor"},
                             content_type="application/json").json()
        self.assertTrue(r["ok"])
        self.assertEqual(Equipo.objects.get(pk=self.eq.pk).horometro, self.eq.horometro + 100)

    def test_menor_se_acepta_como_correccion_con_motivo(self):
        from .models import Lectura

        sid = self.enviar(self.eq.horometro - 10).json()["id"]
        self.entrar("encargada")
        url = f"/api/solicitudes/{sid}/aceptar/"
        self.assertTrue(self.client.post(url, {}, content_type="application/json").json()["requiereMotivo"])
        r = self.client.post(url, {"motivo": "Horómetro reemplazado"}, content_type="application/json").json()
        self.assertTrue(r["ok"])
        l = Lectura.objects.get(solicitud__id=sid)
        self.assertTrue(l.es_correccion)

    def test_rechazar_y_permisos(self):
        sid = self.enviar(self.eq.horometro + 5).json()["id"]
        self.assertEqual(self.client.get(f"/api/solicitudes/{sid}/foto/").status_code, 403)  # sin sesión
        self.entrar("asistente")
        self.assertEqual(self.client.post(f"/api/solicitudes/{sid}/rechazar/", {"motivo": "x"},
                                          content_type="application/json").status_code, 403)
        self.entrar("admin")
        url = f"/api/solicitudes/{sid}/rechazar/"
        self.assertEqual(self.client.post(url, {}, content_type="application/json").status_code, 400)
        self.assertEqual(self.client.post(url, {"motivo": "Foto borrosa"}, content_type="application/json").status_code, 204)

    def test_limite_de_envios(self):
        codigos = [self.enviar(self.eq.horometro + 1).status_code for _ in range(7)]
        self.assertEqual(codigos[-1], 429)


@override_settings(MEDIA_ROOT=tempfile.mkdtemp(prefix="vilas-media-"))
class PermisosYDatosTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("cargar_datos", verbosity=0)

    def setUp(self):
        cache.clear()

    def entrar(self, rol):
        from django.contrib.auth import get_user_model

        self.client.force_login(get_user_model().objects.get(perfil__rol=rol))

    def test_sin_rol_ti(self):
        from django.contrib.auth import get_user_model

        from .reglas import PERMISOS

        self.assertNotIn("ti", PERMISOS)
        self.assertFalse(get_user_model().objects.filter(username="ti@vilasmotors.cl").exists())
        # El administrador hace lo que hacía TI
        self.assertTrue({"verDispositivos", "gestionarDispositivos", "auditoria"} <= set(PERMISOS["admin"]))

    def test_todos_los_equipos_con_patente_distinta(self):
        from .models import Equipo

        self.assertFalse(Equipo.objects.filter(patente__in=["", "—"]).exists())
        self.assertEqual(Equipo.objects.values("patente").distinct().count(), Equipo.objects.count())

    def test_asistente_y_practicante_solo_ven_solicitudes(self):
        from .models import Equipo

        eq = Equipo.objects.filter(activo=True).exclude(dispositivos__estado="online").first()
        foto = SimpleUploadedFile("h.jpg", JPEG, content_type="image/jpeg")
        sid = self.client.post(f"/api/qr/{eq.qr_token}/lectura/",
                               {"rut": "15234876-2", "valor": eq.horometro + 1, "foto": foto}).json()["id"]
        for rol in ("asistente", "practicante"):
            self.entrar(rol)
            self.assertEqual(self.client.get("/api/solicitudes/").status_code, 200)
            self.assertEqual(self.client.get(f"/api/solicitudes/{sid}/foto/").status_code, 200)
            self.assertEqual(self.client.get("/api/solicitudes/pendientes/").json()["pendientes"], 1)
            for accion in ("aceptar", "rechazar"):
                r = self.client.post(f"/api/solicitudes/{sid}/{accion}/", {"motivo": "x"}, content_type="application/json")
                self.assertEqual(r.status_code, 403)

    def test_qr_asistente_ve_pero_no_regenera(self):
        from .models import Equipo

        eq = Equipo.objects.first()
        self.entrar("asistente")
        self.assertEqual(self.client.get(f"/api/equipos/{eq.id}/qr/").json()["token"], eq.qr_token)
        self.assertEqual(self.client.post(f"/api/equipos/{eq.id}/qr/").status_code, 403)
        self.entrar("practicante")
        self.assertEqual(self.client.get(f"/api/equipos/{eq.id}/qr/").status_code, 403)
        self.entrar("encargada")
        nuevo = self.client.post(f"/api/equipos/{eq.id}/qr/").json()["token"]
        self.assertNotEqual(nuevo, eq.qr_token)

    def test_firma_cambia_con_solicitud_nueva(self):
        from .models import Equipo

        self.entrar("encargada")
        antes = self.client.get("/api/solicitudes/pendientes/").json()["firma"]
        eq = Equipo.objects.filter(activo=True).exclude(dispositivos__estado="online").first()
        foto = SimpleUploadedFile("h.jpg", JPEG, content_type="image/jpeg")
        self.client.post(f"/api/qr/{eq.qr_token}/lectura/", {"rut": "15234876-2", "valor": eq.horometro + 1, "foto": foto})
        self.assertNotEqual(self.client.get("/api/solicitudes/pendientes/").json()["firma"], antes)
