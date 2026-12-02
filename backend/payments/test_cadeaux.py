"""
Offrir des mois à un élève (payments.cadeaux, docs-offrir/CAHIER-DES-CHARGES.md § 12) : l'achat, l'émission du code, sa
lecture publique, l'activation (correction de série comprise), le nouveau code unique, la limite de trois codes et le
rappel du cinquième jour.
"""
from datetime import timedelta
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from catalog.models import Cursus, Examen
from revendeurs.models import AttributionRevendeur, Commission, Revendeur, StatutRevendeur, TypeRevendeur
from subscriptions.models import Campagne, DureeMode, InscriptionInedite, Plan, Subscription
from users.models import Profil, User

from . import cadeaux
from .models import CodeCadeau, StatutCodeCadeau, StatutTransaction, Transaction


def _plan_au_mois(cursus, prix=2000):
    return Plan.objects.create(
        name=f"{cursus} - Au mois", cursus=cursus, price=prix, duration_mode=DureeMode.MENSUEL,
    )


class _Base(TestCase):
    def setUp(self):
        self.bac_c = Cursus.objects.get(examen=Examen.BAC, series__code="C")
        self.bac_d = Cursus.objects.get(examen=Examen.BAC, series__code="D")
        self.plan = _plan_au_mois(self.bac_c)
        self.plan_d = _plan_au_mois(self.bac_d)
        self.oncle = User.objects.create_user(phone_number="677000101", password="x")
        self.famille = User.objects.create_user(phone_number="677000202", password="x")
        self.enfant = self.famille.profils.first()
        self.client_oncle = APIClient()
        self.client_oncle.force_authenticate(user=self.oncle)
        self.client_famille = APIClient()
        self.client_famille.force_authenticate(user=self.famille)
        self.notifier = patch("payments.models._notifier_utilisateur").start()
        self.addCleanup(patch.stopall)

    def _transaction(self, *, mois=2, statut=StatutTransaction.SUCCESSFUL, message=""):
        return Transaction.objects.create(
            user=self.oncle, plan=self.plan, amount=2000 * mois, phone_number="677000101", profil=None,
            est_cadeau=True, mois=mois, status=statut, provider_reference="ref-cadeau", message_cadeau=message,
        )

    def _code_paye(self, **kwargs):
        transaction = self._transaction(**kwargs)
        transaction._confirmer_succes()
        return transaction.codes_cadeaux.get()


class AchatTests(_Base):
    @patch("payments.campay_client.init_collect")
    def test_l_achat_se_paie_au_prix_de_reference_sans_campagne(self, mock_init):
        mock_init.return_value = {"reference": "ref-1", "operator": "MTN"}
        maintenant = timezone.now()
        Campagne.objects.create(nom="Rentrée", pourcentage=10, debut=maintenant - timedelta(days=1), fin=maintenant + timedelta(days=5))

        response = self.client_oncle.post(
            "/payments/cadeaux/acheter/",
            {"plan_id": self.plan.id, "mois": 3, "phone_number": "677000101", "message": "  Bon courage,   Awa ! "},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        transaction = Transaction.objects.get()
        self.assertTrue(transaction.est_cadeau)
        self.assertIsNone(transaction.profil)
        self.assertIsNone(transaction.campagne)
        self.assertEqual(transaction.amount, 6000)
        self.assertEqual(transaction.message_cadeau, "Bon courage, Awa !")
        self.assertIn("Cadeau", mock_init.call_args.kwargs.get("description", "") or str(mock_init.call_args))

    def test_seul_l_abonnement_au_mois_s_offre(self):
        fixe = Plan.objects.create(name="Fixe", cursus=self.bac_c, price=2000, duration_days=30)
        response = self.client_oncle.post(
            "/payments/cadeaux/acheter/", {"plan_id": fixe.id, "phone_number": "677000101"}, format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["code"], "plan_non_offrable")

    def test_un_mot_trop_long_est_refuse(self):
        response = self.client_oncle.post(
            "/payments/cadeaux/acheter/",
            {"plan_id": self.plan.id, "phone_number": "677000101", "message": "x" * 141}, format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["code"], "message_trop_long")

    @patch("payments.campay_client.init_collect")
    def test_un_quatrieme_code_est_refuse_avant_tout_appel_a_campay(self, mock_init):
        for _ in range(3):
            self._code_paye()

        response = self.client_oncle.post(
            "/payments/cadeaux/acheter/", {"plan_id": self.plan.id, "phone_number": "677000101"}, format="json",
        )

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data["code"], "limite_cadeaux")
        mock_init.assert_not_called()
        self.assertEqual(Transaction.objects.filter(status=StatutTransaction.PENDING).count(), 0)

    @patch("payments.campay_client.init_collect")
    def test_un_code_active_expire_ou_annule_libere_une_place(self, mock_init):
        mock_init.return_value = {"reference": "ref-x"}
        actif, expire, annule = self._code_paye(), self._code_paye(), self._code_paye()
        cadeaux.activer(actif, user=self.famille, profil=self.enfant)
        CodeCadeau.objects.filter(pk=expire.pk).update(expire_le=timezone.now() - timedelta(minutes=1))
        cadeaux.annuler(annule, admin_user=self.oncle)

        response = self.client_oncle.post(
            "/payments/cadeaux/acheter/", {"plan_id": self.plan.id, "phone_number": "677000101"}, format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)

    def test_une_demande_de_cadeau_en_attente_compte_dans_la_limite(self):
        self._code_paye()
        self._code_paye()
        self._transaction(statut=StatutTransaction.PENDING)
        with self.assertRaises(cadeaux.CadeauRefuse):
            cadeaux.verifier_limite(self.oncle)

    def test_la_page_d_abonnement_ne_reprend_pas_l_attente_d_un_cadeau(self):
        self._transaction(statut=StatutTransaction.PENDING)
        self.assertEqual(self.client_oncle.get("/payments/en-cours/").data, {"en_cours": False})


class EmissionTests(_Base):
    def test_la_confirmation_emet_un_code_et_n_ouvre_aucun_acces(self):
        code = self._code_paye(mois=2, message="Courage")

        self.assertEqual(len(code.code), 8)
        self.assertTrue(set(code.code) <= set(cadeaux.ALPHABET))
        self.assertEqual(code.mois, 2)
        self.assertEqual(code.message, "Courage")
        self.assertEqual(code.statut, StatutCodeCadeau.A_ACTIVER)
        self.assertAlmostEqual(code.expire_le, timezone.now() + timedelta(days=7), delta=timedelta(minutes=1))
        self.assertFalse(Subscription.objects.exists())
        self.assertTrue(self.notifier.called)
        self.assertIn(code.code_affiche, self.notifier.call_args.args[1])

    def test_une_double_confirmation_n_emet_qu_un_code(self):
        transaction = self._transaction()
        transaction._confirmer_succes()
        transaction._confirmer_succes()
        self.assertEqual(transaction.codes_cadeaux.count(), 1)

    @patch("payments.campay_client.get_transaction_status")
    def test_le_statut_du_paiement_rend_le_code(self, mock_status):
        mock_status.return_value = {"status": "SUCCESSFUL", "reference": "ref-cadeau"}
        transaction = self._transaction(statut=StatutTransaction.PENDING)

        response = self.client_oncle.get(f"/payments/status/{transaction.id}/")

        self.assertEqual(response.data["status"], "SUCCESSFUL")
        self.assertEqual(response.data["cadeau"]["code"], transaction.codes_cadeaux.get().code_affiche)
        self.assertEqual(response.data["cadeau"]["statut"], StatutCodeCadeau.A_ACTIVER)

    def test_la_commission_suit_le_revendeur_de_l_acheteur(self):
        vendeur = User.objects.create_user(phone_number="699000001", password="x")
        revendeur = Revendeur.objects.create(
            user=vendeur, type=TypeRevendeur.REPETITEUR, nom_affiche="R", code="REVCAD", statut=StatutRevendeur.ACTIF,
        )
        AttributionRevendeur.objects.create(revendeur=revendeur, client=self.oncle)

        code = self._code_paye(mois=2)

        commission = Commission.objects.get()
        self.assertEqual(commission.client, self.oncle)
        self.assertEqual(commission.base_fcfa, 4000)
        self.assertEqual(commission.transaction, code.transaction)

    def test_un_cadeau_n_apparait_pas_parmi_les_paiements_d_abonnement(self):
        self._code_paye()
        self.assertEqual(self.client_oncle.get("/payments/mine/").data, [])


class ConsultationTests(_Base):
    def test_la_lecture_publique_dit_l_essentiel_sans_l_acheteur(self):
        code = self._code_paye(mois=2, message="Pour Awa")

        response = APIClient().get(f"/payments/cadeaux/consulter/{code.code.lower()[:4]}-{code.code[4:]}/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["statut"], StatutCodeCadeau.A_ACTIVER)
        self.assertEqual(response.data["mois"], 2)
        self.assertEqual(response.data["message"], "Pour Awa")
        self.assertEqual({s["plan_id"] for s in response.data["series"]}, {self.plan.id, self.plan_d.id})
        self.assertNotIn("677000101", str(response.data))

    def test_un_code_inconnu_repond_404(self):
        response = APIClient().get("/payments/cadeaux/consulter/ZZZZZZZZ/")
        self.assertEqual(response.status_code, 404)

    def test_un_code_active_ne_montre_que_son_statut(self):
        code = self._code_paye()
        cadeaux.activer(code, user=self.famille, profil=self.enfant)
        response = APIClient().get(f"/payments/cadeaux/consulter/{code.code}/")
        self.assertEqual(response.data, {"statut": StatutCodeCadeau.ACTIVE, "code": code.code_affiche})


class ActivationTests(_Base):
    def _activer(self, code, client=None, **donnees):
        return (client or self.client_famille).post(
            "/payments/cadeaux/activer/", {"code": code.code_affiche, **donnees}, format="json",
        )

    def test_l_activation_ouvre_l_acces_et_les_inedites_avec_les_bonnes_dates(self):
        code = self._code_paye(mois=2)

        response = self._activer(code)

        self.assertEqual(response.status_code, 200, response.data)
        abonnement = Subscription.objects.get(user=self.famille, profil=self.enfant, cursus=self.bac_c)
        self.assertAlmostEqual(abonnement.expires_at - abonnement.started_at, timedelta(days=60), delta=timedelta(seconds=5))
        self.assertTrue(InscriptionInedite.objects.filter(user=self.famille, profil=self.enfant, cursus=self.bac_c).exists())
        code.refresh_from_db()
        self.assertEqual(code.statut, StatutCodeCadeau.ACTIVE)
        self.assertEqual(code.beneficiaire, self.famille)
        transaction = code.transaction
        transaction.refresh_from_db()
        self.assertEqual(transaction.subscription, abonnement)
        self.assertEqual(transaction.periode_fin, abonnement.expires_at)
        messages = [appel.args[1] for appel in self.notifier.call_args_list]
        self.assertTrue(any("on t'a offert 2 mois" in m and " du " in m for m in messages))
        self.assertTrue(any("a été activé le" in m for m in messages))

    def test_un_enfant_deja_abonne_voit_son_acces_prolonge(self):
        debut = timezone.now() - timedelta(days=10)
        abonnement = Subscription.objects.create(
            user=self.famille, profil=self.enfant, cursus=self.bac_c, started_at=debut,
            expires_at=debut + timedelta(days=30), duration_mode=DureeMode.MENSUEL,
        )
        fin_avant = abonnement.expires_at

        self._activer(self._code_paye(mois=1))

        abonnement.refresh_from_db()
        self.assertEqual(abonnement.expires_at, fin_avant + timedelta(days=30))
        self.assertEqual(abonnement.started_at, debut)

    def test_la_famille_peut_corriger_la_serie_dans_le_meme_examen(self):
        code = self._code_paye()

        response = self._activer(code, plan_id=self.plan_d.id)

        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(Subscription.objects.filter(user=self.famille, cursus=self.bac_d).exists())
        self.assertFalse(Subscription.objects.filter(user=self.famille, cursus=self.bac_c).exists())
        code.refresh_from_db()
        self.assertEqual(code.plan_active, self.plan_d)

    def test_un_autre_examen_est_refuse(self):
        probatoire = Cursus.objects.filter(examen=Examen.PROBATOIRE, series__code="C").first()
        autre = _plan_au_mois(probatoire)
        code = self._code_paye()

        response = self._activer(code, plan_id=autre.id)

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data["code"], "serie_refusee")
        self.assertFalse(Subscription.objects.exists())

    def test_une_serie_sans_assez_de_mois_avant_l_examen_est_refusee(self):
        code = self._code_paye(mois=3)
        with patch.object(Plan, "mois_max", lambda plan: 1 if plan.pk == self.plan_d.pk else 10):
            response = self._activer(code, plan_id=self.plan_d.id)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.data["code"], "serie_refusee")

    def test_un_code_expire_annule_ou_deja_active_est_refuse(self):
        expire, annule, active = self._code_paye(), self._code_paye(), self._code_paye()
        CodeCadeau.objects.filter(pk=expire.pk).update(expire_le=timezone.now() - timedelta(seconds=1))
        cadeaux.annuler(annule, admin_user=self.oncle)
        self.assertEqual(self._activer(active).status_code, 200)

        self.assertEqual(self._activer(expire).data["code"], "code_expire")
        self.assertEqual(self._activer(annule).data["code"], "code_annule")
        self.assertEqual(self._activer(active).data["code"], "code_active")

    def test_un_profil_etranger_au_compte_est_refuse(self):
        code = self._code_paye()
        response = self._activer(code, profil_id=self.oncle.profils.first().id)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["code"], "profil_invalide")

    def test_un_parent_choisit_l_enfant(self):
        cadet = Profil.objects.create(compte=self.famille, prenom="Cadet")
        self._activer(self._code_paye(), profil_id=cadet.id)
        self.assertTrue(Subscription.objects.filter(user=self.famille, profil=cadet).exists())

    def test_en_session_enfant_le_code_va_au_profil_actif(self):
        cadet = Profil.objects.create(compte=self.famille, prenom="Cadet")
        client = APIClient()
        client.force_authenticate(user=self.famille, token={"restreint": True, "profil_id": cadet.id})

        response = self._activer(self._code_paye(), client=client, profil_id=self.enfant.id)

        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(Subscription.objects.filter(user=self.famille, profil=cadet).exists())
        self.assertFalse(Subscription.objects.filter(profil=self.enfant).exists())

    def test_deux_activations_n_ouvrent_qu_un_acces(self):
        code = self._code_paye()
        cadeaux.activer(code, user=self.famille, profil=self.enfant)
        with self.assertRaises(cadeaux.CadeauRefuse):
            cadeaux.activer(code, user=self.famille, profil=self.enfant)
        self.assertEqual(Subscription.objects.count(), 1)


class NouveauCodeTests(_Base):
    def _demander(self, code, client=None):
        return (client or self.client_oncle).post(f"/payments/cadeaux/{code.id}/nouveau-code/")

    def test_un_code_expire_donne_un_nouveau_code_de_sept_jours_une_seule_fois(self):
        code = self._code_paye(mois=2, message="Courage")
        CodeCadeau.objects.filter(pk=code.pk).update(expire_le=timezone.now() - timedelta(hours=1))

        response = self._demander(code)

        self.assertEqual(response.status_code, 201, response.data)
        # La carte de « Mes cadeaux » garde le montant payé après le remplacement.
        self.assertEqual(response.data["montant"], code.transaction.amount)
        nouveau = CodeCadeau.objects.get(remplace=code)
        self.assertEqual((nouveau.mois, nouveau.plan, nouveau.message), (2, self.plan, "Courage"))
        self.assertAlmostEqual(nouveau.expire_le, timezone.now() + timedelta(days=7), delta=timedelta(minutes=1))
        self.assertEqual(code.statut, StatutCodeCadeau.REMPLACE)
        self.assertEqual(self.client_famille.post(
            "/payments/cadeaux/activer/", {"code": code.code}, format="json",
        ).data["code"], "code_remplace")

        CodeCadeau.objects.filter(pk=nouveau.pk).update(expire_le=timezone.now() - timedelta(hours=1))
        second = self._demander(nouveau)
        self.assertEqual(second.status_code, 409)
        self.assertEqual(second.data["code"], "deja_renouvele")

    def test_un_code_encore_valable_ou_active_ne_se_remplace_pas(self):
        valable, active = self._code_paye(), self._code_paye()
        cadeaux.activer(active, user=self.famille, profil=self.enfant)
        self.assertEqual(self._demander(valable).data["code"], "pas_expire")
        self.assertEqual(self._demander(active).data["code"], "code_active")

    def test_seul_l_acheteur_peut_demander_un_nouveau_code(self):
        code = self._code_paye()
        CodeCadeau.objects.filter(pk=code.pk).update(expire_le=timezone.now() - timedelta(hours=1))
        self.assertEqual(self._demander(code, client=self.client_famille).status_code, 404)

    def test_le_nouveau_code_ne_compte_pas_dans_la_limite_pour_etre_emis(self):
        expire = self._code_paye()
        self._code_paye()
        self._code_paye()
        CodeCadeau.objects.filter(pk=expire.pk).update(expire_le=timezone.now() - timedelta(hours=1))
        self.assertEqual(self._demander(expire).status_code, 201)

    def test_mes_cadeaux_montre_le_code_en_cours_et_les_mois_recus(self):
        code = self._code_paye(mois=2)
        CodeCadeau.objects.filter(pk=code.pk).update(expire_le=timezone.now() - timedelta(hours=1))
        nouveau = cadeaux.renouveler(CodeCadeau.objects.get(pk=code.pk), user=self.oncle)
        cadeaux.activer(nouveau, user=self.famille, profil=self.enfant)

        offerts = self.client_oncle.get("/payments/cadeaux/mine/").data["offerts"]
        recus = self.client_famille.get("/payments/cadeaux/mine/").data["recus"]

        self.assertEqual([o["code"] for o in offerts], [nouveau.code_affiche])
        self.assertEqual(offerts[0]["statut"], StatutCodeCadeau.ACTIVE)
        self.assertEqual(offerts[0]["montant"], 4000)
        self.assertEqual(len(recus), 1)
        self.assertEqual(recus[0]["mois"], 2)
        self.assertIsNotNone(recus[0]["periode_fin"])


class RappelTests(_Base):
    def _a_midi(self, jours):
        return timezone.localtime(timezone.now()).replace(hour=12, minute=0) + timedelta(days=jours)

    def test_un_rappel_au_cinquieme_jour_une_seule_fois(self):
        code = self._code_paye()
        CodeCadeau.objects.filter(pk=code.pk).update(cree_le=self._a_midi(-5), expire_le=self._a_midi(2))
        self.notifier.reset_mock()

        self.assertEqual(cadeaux.rappeler_codes_a_activer(self._a_midi(0)), 1)
        self.assertEqual(cadeaux.rappeler_codes_a_activer(self._a_midi(0)), 0)
        self.assertIn("n'a pas encore été activé", self.notifier.call_args.args[1])

    def test_pas_de_rappel_trop_tot_ni_la_nuit_ni_pour_un_code_active(self):
        jeune, active = self._code_paye(), self._code_paye()
        CodeCadeau.objects.filter(pk=jeune.pk).update(cree_le=self._a_midi(-3), expire_le=self._a_midi(4))
        CodeCadeau.objects.filter(pk=active.pk).update(cree_le=self._a_midi(-5), expire_le=self._a_midi(2))
        cadeaux.activer(CodeCadeau.objects.get(pk=active.pk), user=self.famille, profil=self.enfant)

        self.assertEqual(cadeaux.rappeler_codes_a_activer(self._a_midi(0)), 0)
        nuit = self._a_midi(0).replace(hour=3)
        CodeCadeau.objects.filter(pk=jeune.pk).update(cree_le=nuit - timedelta(days=5))
        self.assertEqual(cadeaux.rappeler_codes_a_activer(nuit), 0)
