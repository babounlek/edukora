"""
Provenance d'un compte : le lien marqué (`?src=whatsapp-chaine`, ou `utm_source`) par lequel le visiteur est arrivé
avant de s'inscrire. Le navigateur la garde 30 jours (voir frontend lib/provenance.ts) et l'envoie avec la
vérification du code ou la connexion Google ; elle n'est notée que sur un compte qui vient d'être créé, une seule
fois. Un compte ancien qui se reconnecte après avoir cliqué un lien n'est pas « venu » par ce lien.
"""

import re
from datetime import timedelta

from django.utils import timezone

# Même forme que côté navigateur : un mot choisi par l'équipe, en minuscules, chiffres et tirets.
FORME = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")
# Le compte est créé à la vérification du code : quelques minutes couvrent une requête lente ou rejouée.
DELAI_CREATION = timedelta(minutes=15)


def provenance_valide(valeur):
    """La provenance reçue, nettoyée, ou "" si elle n'a pas la forme attendue."""
    if not isinstance(valeur, str):
        return ""
    valeur = valeur.strip().lower()
    return valeur if FORME.match(valeur) else ""


def noter_provenance(user, valeur, maintenant=None):
    """Note la provenance d'un compte qui vient d'être créé et n'en a pas encore. Une valeur mal formée est
    ignorée sans erreur : la connexion passe avant la mesure."""
    valeur = provenance_valide(valeur)
    if not valeur or user.provenance:
        return False
    maintenant = maintenant or timezone.now()
    if user.date_joined < maintenant - DELAI_CREATION:
        return False
    user.provenance = valeur
    user.save(update_fields=["provenance"])
    return True
