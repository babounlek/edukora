"""
GET /catalog/accueil/?country=cm&langue=fr : ce que la vitrine de l'accueil affiche en chiffres et en témoignages, en UN
appel (audit de l'accueil du 2026-11-15, R9). Elle en faisait quatre : la liste des épreuves, celle des cours et celle des
matières, chacune pour n'en lire que le total, puis les témoignages.

Les chiffres ne sont pas recomptés ici : la vue interroge les vues des listes elles-mêmes, avec les mêmes paramètres et
la même session. Une puce « 1 565 épreuves corrigées » mène à une liste qui affiche 1 565 : recompter à part (autre
filtre de langue, inédites oubliées, matières masquées d'un abonné) finirait par dire un autre nombre que la liste.

Seule exception, les Fiches EduKora : leur liste est rangée par examen et par matière, aucune ne couvre tout un pays.
Elles sont comptées avec le filtre des listes de fiches (memos.services.visibles), restreint au pays et à la langue.
Le chiffre a remplacé celui des matières dans la bande de l'accueil (2026-11-29).
"""
import copy

from django.http import QueryDict
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from memos.services import visibles as fiches_visibles

from .views import CoursListView, LessonListView, TemoignageListView, _filtre_langue


def _donnees(vue, request, **params):
    """Les données que `vue` répond à `request` avec ces paramètres d'adresse, sans passer par le réseau."""
    sous_requete = copy.copy(request._request)
    adresse = QueryDict(mutable=True)
    adresse.update({cle: valeur for cle, valeur in params.items() if valeur})
    sous_requete.GET = adresse
    return vue.as_view()(sous_requete).data


def _nombre_de_fiches(request, country):
    """
    Les Fiches EduKora publiées du pays, dans la langue de l'interface. Une fiche compte une fois, même quand elle prépare
    plusieurs examens (une fiche de la série D rattachée à C, E et TI, par exemple).
    """
    fiches = fiches_visibles().filter(**_filtre_langue(request, "subject__langue"))
    if country:
        fiches = fiches.filter(subject__country__code__iexact=country)
    return fiches.distinct().count()


class AccueilView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        perimetre = {
            "country": request.query_params.get("country") or "",
            "langue": request.query_params.get("langue") or "",
        }
        return Response({
            "epreuves": _donnees(LessonListView, request, **perimetre)["count"],
            "cours": _donnees(CoursListView, request, **perimetre)["count"],
            "fiches": _nombre_de_fiches(request, perimetre["country"]),
            # Dans la langue de l'interface, comme les chiffres : un avis écrit en anglais ne s'affiche pas sur /cm.
            "temoignages": _donnees(TemoignageListView, request, langue=perimetre["langue"]),
        })
