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
