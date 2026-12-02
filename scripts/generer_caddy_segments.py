#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Génère les redirections 301 `/en/<segments français>` -> `/en/<segments anglais>` du Caddyfile.

Usage :
    python scripts/generer_caddy_segments.py --ecrire     réécrit le bloc entre les deux marqueurs
    python scripts/generer_caddy_segments.py --verifier   code 1 si le Caddyfile n'est pas à jour (utilisé par les tests)

Source : frontend/src/lib/i18n/segments-url.json (la même table que le routeur et le backend). Chaque route
dont au moins un segment fixe est traduit donne UNE règle : une ancienne forme française sous /en (lien déjà
partagé, saisie à la main) est renvoyée en 301 vers la forme anglaise, pour qu'une page n'ait qu'une adresse.
Le français (sans préfixe /en) n'est pas concerné.
"""
import json
import re
import sys
from pathlib import Path

RACINE = Path(__file__).resolve().parent.parent
JSON_SEGMENTS = RACINE / "frontend" / "src" / "lib" / "i18n" / "segments-url.json"
CADDYFILE = RACINE / "docker" / "caddy" / "Caddyfile"
DEBUT = "    # >>> redirections-segments-en (GÉNÉRÉ par scripts/generer_caddy_segments.py : ne pas modifier à la main)"
FIN = "    # <<< redirections-segments-en"
DEBUT_404 = "    # >>> routes-spa-connues (GÉNÉRÉ par scripts/generer_caddy_segments.py : ne pas modifier à la main)"
FIN_404 = "    # <<< routes-spa-connues"
REPERE_404 = "    # Toute autre adresse = une page de l'application"
MOTEURS = "googlebot|google-inspectiontool|bingbot|bingpreview|duckduckbot|yandexbot|baiduspider|applebot/"


def _regex_route(patron, segments, anglais):
    morceaux = []
    for p in (s for s in patron.split("/") if s):
        if p == ":country":
            morceaux.append("[a-z]{2}")
        elif p.startswith(":"):
            morceaux.append("[^/]+")
        else:
            morceaux.append(re.escape(segments.get(p, p) if anglais else p))
    return "/" + "/".join(morceaux)


def generer_routes_connues(donnees):
    """Le bloc des routes de l'application, pour répondre un VRAI 404 aux moteurs de recherche sur une adresse qui n'en
    est pas une (la SPA répondait 200 avec son index.html : « soft 404 »). Un visiteur n'est jamais concerné : il garde
    la page « introuvable » de l'application. Les formes françaises et anglaises de chaque route (table partagée avec
    le routeur), plus « / », « /en », « /<pays> » et « /en/<pays> » qui n'ont pas de motif propre."""
    segments = donnees["segments"]
    alternatives = ["/", "/en", "/[a-z]{2}", "/en/[a-z]{2}"]
    for patron in donnees["patrons"]:
        alternatives.append(_regex_route(patron, segments, anglais=False))
        alternatives.append("/en" + _regex_route(patron, segments, anglais=True))
    regex = "^(?:" + "|".join(dict.fromkeys(alternatives)) + ")/?$"
    return "\n".join([
        DEBUT_404,
        "    # Un moteur de recherche qui demande une adresse que l'application ne connaît pas reçoit un vrai 404 (un visiteur,",
        "    # lui, garde la page introuvable de l'application). Un fichier existant passe toujours.",
        "    @bot_adresse_inconnue {",
        f"        header_regexp User-Agent (?i)({MOTEURS})",
        f"        not path_regexp {regex}",
        "        not file {",
        "            root /srv/frontend",
        "            try_files {path}",
        "        }",
        "    }",
        "    handle @bot_adresse_inconnue {",
        '        header Cache-Control "no-store"',
        '        respond "Not found" 404',
        "    }",
        FIN_404,
    ]) + "\n"


def generer(donnees):
    segments = donnees["segments"]
    lignes = [
        DEBUT,
        "    # Une URL anglaise portant encore des segments français (/en/cm/epreuves/x) est redirigée en 301 vers sa forme",
        "    # anglaise (/en/cm/past-papers/x) : une page, une adresse. La query est conservée (sans « ? » orphelin).",
        "    map {http.request.uri.query} {qs_en} {",
        '        ""      ""',
        '        default "?{http.request.uri.query}"',
        "    }",
    ]
    numero = 0
    for patron in donnees["patrons"]:
        parts = [p for p in patron.split("/") if p]
        if not any(p in segments for p in parts):
            continue  # rien à traduire : identique dans les deux langues
        numero += 1
        regex, cible, groupe = ["^/en"], ["/en"], 0
        for p in parts:
            if p.startswith(":"):
                groupe += 1
                regex.append("/([a-z]{2})" if p == ":country" else "/([^/]+)")
                cible.append(f"/{{re.seg{numero}.{groupe}}}")
            else:
                regex.append("/" + p)
                cible.append("/" + segments.get(p, p))
        lignes.append(f"    @seg_en_{numero} path_regexp seg{numero} {''.join(regex)}/?$")
        lignes.append(f"    redir @seg_en_{numero} {''.join(cible)}{{qs_en}} 301")
    lignes.append(FIN)
    return "\n".join(lignes) + "\n"


def appliquer(contenu, bloc, debut=DEBUT, fin=FIN, repere="    handle_path /static/*"):
    """Remplace le bloc balisé, ou l'insère avant `repere`."""
    motif = re.compile(re.escape(debut) + r".*?" + re.escape(fin) + r"\n", re.S)
    if motif.search(contenu):
        return motif.sub(lambda _m: bloc, contenu)
    assert repere in contenu, "repère introuvable dans le Caddyfile"
    return contenu.replace(repere, bloc + "\n" + repere, 1)


def main():
    donnees = json.loads(JSON_SEGMENTS.read_text(encoding="utf-8"))
    with open(CADDYFILE, encoding="utf-8", newline="") as f:
        brut = f.read()
    # Sous Windows, git (core.autocrlf) extrait le Caddyfile en CRLF : les balises suivies d'un retour chariot n'étaient
    # plus reconnues et chaque passage AJOUTAIT un second bloc au lieu de remplacer le premier (2026-12-02). Le travail se
    # fait en LF ; les fins de ligne du fichier sont rendues telles quelles à l'écriture.
    crlf = "\r\n" in brut
    contenu = brut.replace("\r\n", "\n")
    attendu = appliquer(contenu, generer(donnees))
    attendu = appliquer(attendu, generer_routes_connues(donnees), DEBUT_404, FIN_404, REPERE_404)
    if "--verifier" in sys.argv:
        if attendu != contenu:
            print("Caddyfile obsolète : relancer scripts/generer_caddy_segments.py --ecrire", file=sys.stderr)
            return 1
        print("Caddyfile à jour")
        return 0
    with open(CADDYFILE, "w", encoding="utf-8", newline="") as f:
        f.write(attendu.replace("\n", "\r\n") if crlf else attendu)
    print(f"{attendu.count('redir @seg_en_')} redirections écrites dans {CADDYFILE}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
