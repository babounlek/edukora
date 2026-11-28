"""
Provenance d'un compte (2026-11-28) : le lien marqué par lequel le visiteur est arrivé (`?src=whatsapp-chaine`) est
noté sur le compte à sa création, une seule fois, et sert au rapport « D'où viennent les élèves » de l'admin.
"""

from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from analytics.models import AnalyticsEvent, EventName
from analytics.provenance import SANS_LIEN, par_provenance
from catalog.models import Cursus, Examen
from payments.models import StatutTransaction, Transaction
from subscriptions.models import Plan

from .models import OTPCode, User
from .provenance import noter_provenance, provenance_valide


class NoterProvenanceTests(TestCase):
    def test_un_compte_qui_vient_d_etre_cree_porte_sa_provenance(self):
        user = User.objects.create_user(phone_number="677300001")

        self.assertTrue(noter_provenance(user, "whatsapp-chaine"))
        user.refresh_from_db()
        self.assertEqual(user.provenance, "whatsapp-chaine")

    def test_un_ancien_compte_qui_se_reconnecte_n_est_pas_venu_par_ce_lien(self):
        user = User.objects.create_user(phone_number="677300002")
        User.objects.filter(pk=user.pk).update(date_joined=timezone.now() - timedelta(days=3))
        user.refresh_from_db()

        self.assertFalse(noter_provenance(user, "whatsapp-chaine"))
        user.refresh_from_db()
        self.assertEqual(user.provenance, "")

    def test_la_premiere_provenance_n_est_jamais_remplacee(self):
        user = User.objects.create_user(phone_number="677300003")
        noter_provenance(user, "facebook")

        self.assertFalse(noter_provenance(user, "whatsapp-chaine"))
        self.assertEqual(User.objects.get(pk=user.pk).provenance, "facebook")

    def test_une_valeur_mal_formee_est_ignoree(self):
        for valeur in ["", None, 42, "WhatsApp Chaîne!", "<script>", "x" * 41, "-tiret"]:
            with self.subTest(valeur=valeur):
                self.assertEqual(provenance_valide(valeur), "")
        self.assertEqual(provenance_valide(" WhatsApp-Chaine "), "whatsapp-chaine")


class InscriptionAvecProvenanceTests(TestCase):
    @patch("users.otp_service.get_sms_backend")
    def test_l_inscription_par_telephone_note_la_provenance(self, _sms):
        client = APIClient()
        client.post("/auth/otp/request/", {"phone_number": "677300010"})
        otp = OTPCode.objects.get(destination="+237677300010")

        reponse = client.post(
            "/auth/otp/verify/", {"phone_number": "677300010", "code": otp.code, "provenance": "whatsapp-chaine"},
        )

        self.assertEqual(reponse.status_code, 200)
        self.assertEqual(User.objects.get(phone_number="+237677300010").provenance, "whatsapp-chaine")

    @patch("users.otp_service.get_sms_backend")
    def test_une_provenance_illisible_ne_bloque_pas_la_connexion(self, _sms):
        client = APIClient()
        client.post("/auth/otp/request/", {"phone_number": "677300011"})
        otp = OTPCode.objects.get(destination="+237677300011")

        reponse = client.post(
            "/auth/otp/verify/", {"phone_number": "677300011", "code": otp.code, "provenance": "<b>pub</b>"},
        )

        self.assertEqual(reponse.status_code, 200)
        self.assertEqual(User.objects.get(phone_number="+237677300011").provenance, "")


class RapportParProvenanceTests(TestCase):
    def setUp(self):
        self.plan = Plan.objects.create(
            name="Mois", cursus=Cursus.objects.get(examen=Examen.BAC, series__code="C"), price=2000, duration_days=30,
        )

    def _compte(self, numero, provenance="", paye=False):
        user = User.objects.create_user(phone_number=numero)
        if provenance:
            noter_provenance(user, provenance)
        if paye:
            Transaction.objects.create(
                user=user, profil=user.profils.first(), plan=self.plan, amount=2000, phone_number=numero,
                status=StatutTransaction.SUCCESSFUL,
            )
        return user

    def test_arrivees_comptes_et_payants_par_lien(self):
        for _ in range(4):
            AnalyticsEvent.objects.create(name=EventName.ARRIVEE_PROVENANCE, properties={"source": "whatsapp-chaine"})
        AnalyticsEvent.objects.create(name=EventName.ARRIVEE_PROVENANCE, properties={"source": "facebook"})
        self._compte("677300020", "whatsapp-chaine", paye=True)
        self._compte("677300021", "whatsapp-chaine")
        self._compte("677300022", paye=True)

        lignes = {l["provenance"]: l for l in par_provenance(30)["lignes"]}

        self.assertEqual(
            {k: lignes["whatsapp-chaine"][k] for k in ("arrivees", "comptes", "payants", "part_comptes", "part_payants")},
            {"arrivees": 4, "comptes": 2, "payants": 1, "part_comptes": 50.0, "part_payants": 50.0},
        )
        self.assertEqual((lignes["facebook"]["arrivees"], lignes["facebook"]["comptes"]), (1, 0))
        self.assertEqual((lignes[SANS_LIEN]["comptes"], lignes[SANS_LIEN]["payants"]), (1, 1))
        self.assertIsNone(lignes[SANS_LIEN]["arrivees"])

    def test_l_evenement_d_arrivee_est_accepte_sans_compte(self):
        reponse = APIClient().post(
            "/analytics/events/",
            {"name": "arrivee_provenance", "properties": {"source": "whatsapp-chaine", "page": "/cm"}},
            format="json",
        )

        self.assertEqual(reponse.status_code, 201)
        self.assertIsNone(AnalyticsEvent.objects.get(name=EventName.ARRIVEE_PROVENANCE).user)

    def test_le_point_de_la_semaine_montre_le_tableau(self):
        admin = User.objects.create_superuser(phone_number="677300099", password="x")
        AnalyticsEvent.objects.create(name=EventName.ARRIVEE_PROVENANCE, properties={"source": "whatsapp-chaine"})
        client = APIClient()
        client.force_login(admin)

        page = client.get("/admin/analytics/analyticsevent/semaine/")

        self.assertEqual(page.status_code, 200)
        self.assertContains(page, "D'où viennent les élèves")
        self.assertContains(page, "whatsapp-chaine")
