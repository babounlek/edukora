"""Fabrique d'une vidéo verticale 1080x1920 à partir d'un fichier de spécification (specs/X.json).

  python outils/fabrique.py specs/A.json                  # voix, chronologie, audio, rendu, MP4
  python outils/fabrique.py specs/A.json --images 1 5 9   # seulement ces instants (aperçus PNG)
  python outils/fabrique.py specs/A.json --refaire-voix   # régénère la voix même si elle existe

Étapes : voix off (edge-tts, un mp3 par scène + minutage mot à mot) -> chronologie et sous-titres (.srt)
-> piste audio normalisée à -16 LUFS -> animation HTML photographiée image par image (Chromium)
-> encodage H.264 + AAC (ffmpeg).
"""
import argparse
import asyncio
import io
import json
import re
import subprocess
from pathlib import Path

import edge_tts
import imageio_ffmpeg
from PIL import Image
from playwright.sync_api import sync_playwright

RACINE = Path(__file__).resolve().parent.parent
FACEBOOK = RACINE.parent / "video-facebook"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
FPS = 30
ATTAQUE, QUEUE, QUEUE_FINALE = 0.25, 0.45, 2.5
MAX_LIGNE = 24
FIN_PHRASE = re.compile(r"[.…?!]$")


# ---------------------------------------------------------------- voix
def duree_mp3(chemin):
    r = subprocess.run([FFMPEG, "-i", str(chemin), "-f", "null", "-"], capture_output=True, text=True)
    dernier = [l for l in r.stderr.splitlines() if "time=" in l][-1]
    h, m, s = dernier.split("time=")[1].split()[0].split(":")
    return int(h) * 3600 + int(m) * 60 + float(s)


async def tts_scene(texte, voix, vitesse, mp3):
    com = edge_tts.Communicate(texte, voix, rate=vitesse, boundary="WordBoundary")
    mots = []
    with open(mp3, "wb") as f:
        async for ev in com.stream():
            if ev["type"] == "audio":
                f.write(ev["data"])
            elif ev["type"] == "WordBoundary":
                mots.append({"mot": ev["text"], "debut": ev["offset"] / 1e7, "duree": ev["duration"] / 1e7})
    return {"duree": duree_mp3(mp3), "mots": mots}


AUDIO_EXT = (".m4a", ".mp3", ".wav", ".aac", ".ogg", ".opus", ".3gp", ".amr", ".flac", ".webm")


def fichiers_enregistres(spec, base):
    """Voix réelle : un fichier par scène (clé « fichier » de la scène) dans spec["voix_reelle"]["dossier"].
    Renvoie {indice de scène: chemin} seulement si TOUTES les scènes ont leur fichier ; sinon None."""
    vr = spec.get("voix_reelle")
    if not vr:
        return None
    dossier = (base / vr["dossier"]).resolve()
    trouves, manquants = {}, []
    for i, sc in enumerate(spec["scenes"]):
        nom = sc.get("fichier", str(i + 1))
        cands = [p for p in dossier.glob(f"{nom}.*") if p.suffix.lower() in AUDIO_EXT] if dossier.exists() else []
        if cands:
            trouves[i] = cands[0]
        else:
            manquants.append(nom)
    if manquants:
        print(f"voix réelle : il manque {', '.join(manquants)} dans {dossier} -> voix de synthèse pour toute la vidéo")
        return None
    return trouves


def segments_parole(wav):
    """Intervalles parlés (début, fin) d'après silencedetect."""
    r = subprocess.run([FFMPEG, "-i", str(wav), "-af", "silencedetect=noise=-38dB:d=0.16", "-f", "null", "-"],
                       capture_output=True, text=True).stderr
    total = duree_mp3(wav)
    debuts = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", r)]
    fins = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", r)]
    segs, cur = [], 0.0
    for d, f in zip(debuts, fins + [total] * (len(debuts) - len(fins))):
        if d - cur > 0.08:
            segs.append((cur, d))
        cur = f
    if total - cur > 0.08:
        segs.append((cur, total))
    return segs or [(0.0, total)]


def _repartir(mots, poids, pieces):
    """Répartit des mots sur des morceaux parlés [(a, b)…], chacun au prorata de son poids."""
    parole, tot, out, x = sum(b - a for a, b in pieces), sum(poids), [], 0.0

    def absolu(v):
        for a, b in pieces:
            if v <= b - a + 1e-9:
                return a + v
            v -= b - a
        return pieces[-1][1]
    for m, p in zip(mots, poids):
        d = parole * p / tot
        out.append({"mot": m, "debut": round(absolu(x), 3), "duree": round(d * 0.92, 3)})
        x += d
    return out


def minuter_texte(texte, segs):
    """Minutage estimé des mots d'un enregistrement (pas de reconnaissance vocale) : chaque mot pèse sa longueur ;
    la position attendue de chaque fin de phrase (ponctuation) est ancrée sur le silence le plus proche (à 0,8 s
    près, dans l'ordre) ; dans chaque phrase, les mots se répartissent sur les seuls passages parlés.
    Suffit pour les sous-titres et les repères des scènes ; contrôler avec --images."""
    mots = [b for b in texte.split() if re.search(r"[0-9A-Za-zÀ-ÿœ]", b)]
    dits = {1: 5, 2: 8, 3: 12, 4: 10}                 # un nombre écrit en chiffres se dit plus long

    def poids_mot(m):
        lettres = re.sub(r"[^A-Za-zÀ-ÿœ]", "", m)
        if len(lettres) >= 2 and lettres.isupper() and lettres not in ("BAC",):
            lettres *= 3                              # sigle épelé : « BEPC », « GCE »
        return len(lettres) + sum(dits.get(len(n), 12) for n in re.findall(r"\d+", m)) + 2
    poids = [poids_mot(m) for m in mots]
    tot, parole = sum(poids), sum(b - a for a, b in segs)
    trous = [(segs[i][1], segs[i + 1][0]) for i in range(len(segs) - 1)]

    def absolu(v):
        for a, b in segs:
            if v <= b - a + 1e-9:
                return a + v
            v -= b - a
        return segs[-1][1]
    fins, cumul = [], 0                               # (indice du dernier mot, instant attendu de la fin)
    for k, m in enumerate(mots[:-1]):
        cumul += poids[k]
        if re.search(r"[.,:;?!…]$", m):
            fins.append((k, absolu(parole * cumul / tot)))
    # Affectation d'ensemble fins de phrase -> silences, dans l'ordre, au moindre écart total (une fin peut rester
    # sans silence, au prix PENALITE).
    PENALITE, LOIN = 1.0, 1.4

    def ecart(e, g):
        g0, g1 = trous[g]
        return 0.0 if g0 <= e <= g1 else min(abs(g0 - e), abs(g1 - e))
    m_, n_ = len(fins), len(trous)
    INF = float("inf")
    dp = [[INF] * (n_ + 1) for _ in range(m_ + 1)]
    choix = [[None] * (n_ + 1) for _ in range(m_ + 1)]
    for j in range(n_ + 1):
        dp[0][j] = 0.0
    for i in range(1, m_ + 1):
        dp[i][0], choix[i][0] = dp[i - 1][0] + PENALITE, "seule"
        for j in range(1, n_ + 1):
            options = [(dp[i][j - 1], "saute"), (dp[i - 1][j] + PENALITE, "seule")]
            d = ecart(fins[i - 1][1], j - 1)
            if d <= LOIN:
                options.append((dp[i - 1][j - 1] + d, "prend"))
            dp[i][j], choix[i][j] = min(options, key=lambda o: o[0])
    if m_ == n_:                                      # autant de silences que de fins de phrase : un pour un
        coupures = [(fins[k][0], *trous[k]) for k in range(m_)]
    else:
        coupures, i, j = [], m_, n_
        while i > 0:
            c = choix[i][j]
            if c == "saute":
                j -= 1
            elif c == "prend":
                coupures.append((fins[i - 1][0], *trous[j - 1])); i -= 1; j -= 1
            else:
                i -= 1
        coupures.reverse()
    out, debut_mot, debut_t = [], 0, segs[0][0]
    for k, fin_t, suite_t in coupures + [(len(mots) - 1, segs[-1][1], None)]:
        pieces = [(max(a, debut_t), min(b, fin_t)) for a, b in segs if min(b, fin_t) - max(a, debut_t) > 0.02]
        pieces = pieces or [(debut_t, max(fin_t, debut_t + 0.1))]
        out += _repartir(mots[debut_mot:k + 1], poids[debut_mot:k + 1], pieces)
        debut_mot, debut_t = k + 1, suite_t
    return out


def faire_voix_reelle(spec, dossier, fichiers, refaire):
    """Nettoie chaque enregistrement (coupe-bas, débruitage léger, silences de début et de fin retirés),
    l'écrit en sN.mp3 à la place de la voix de synthèse, et estime le minutage des mots."""
    for i, sc in enumerate(spec["scenes"]):
        src = fichiers[i]
        mp3, js = dossier / "voix" / f"s{i + 1}.mp3", dossier / "voix" / f"s{i + 1}.mots.json"
        signature = f"enregistrement:{src.name}:{src.stat().st_mtime_ns}"
        if js.exists() and mp3.exists() and not refaire:
            j = json.loads(js.read_text(encoding="utf-8"))
            if j.get("texte") == sc["voix"] and j.get("voix") == signature:
                continue
        coupe = "silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.08"
        af = f"highpass=f=75,afftdn=nf=-28,{coupe},areverse,{coupe},areverse"
        wav = dossier / "voix" / f"s{i + 1}.wav"
        subprocess.run([FFMPEG, "-y", "-v", "error", "-i", str(src), "-af", af, "-ac", "1", "-ar", "48000", str(wav)], check=True)
        subprocess.run([FFMPEG, "-y", "-v", "error", "-i", str(wav), "-b:a", "192k", str(mp3)], check=True)
        segs = segments_parole(wav)
        d = {"duree": duree_mp3(mp3), "mots": minuter_texte(sc["voix"], segs), "texte": sc["voix"], "voix": signature,
             "vitesse": "", "segments": segs}
        wav.unlink()
        js.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"voix réelle s{i + 1} ({src.name}) : {d['duree']:.2f}s, {len(segs)} segment(s) parlé(s)")


def faire_voix(spec, dossier, refaire, base=RACINE):
    (dossier / "voix").mkdir(parents=True, exist_ok=True)
    fichiers = fichiers_enregistres(spec, base)
    if fichiers:
        faire_voix_reelle(spec, dossier, fichiers, refaire)
        return
    for i, sc in enumerate(spec["scenes"]):
        mp3, js = dossier / "voix" / f"s{i + 1}.mp3", dossier / "voix" / f"s{i + 1}.mots.json"
        if js.exists() and mp3.exists() and not refaire:
            j = json.loads(js.read_text(encoding="utf-8"))
            if j.get("texte") == sc["voix"] and j.get("voix") == spec["voix"] and j.get("vitesse") == spec["vitesse"]:
                continue
        d = asyncio.run(tts_scene(sc["voix"], spec["voix"], spec["vitesse"], mp3))
        d.update(texte=sc["voix"], voix=spec["voix"], vitesse=spec["vitesse"])
        js.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"voix s{i + 1}: {d['duree']:.2f}s, {len(d['mots'])} mots")


# ---------------------------------------------------------------- chronologie
def _norm(x):
    return re.sub(r"[^0-9a-zà-ÿœ]", "", x.casefold())


def jetons(texte, mots_tts):
    """Aligne les mots minutés par edge-tts sur les mots du texte (avec leur ponctuation).
    edge-tts fusionne parfois un nombre et le mot suivant (« 26 épreuves ») ou coupe un mot en deux
    (« edukora.africa ») : on regroupe, et chaque groupe devient un « mot » de sous-titre minuté."""
    tok = []
    for b in texte.split():
        if re.fullmatch(r"[?!.…:;,]+", b) and tok:
            # espace insécable : un sous-titre ne commence jamais par « : » ou « ? »
            tok[-1] += (" " + b) if b in ("?", "!", ":", ";") else b
        else:
            tok.append(b)
    groupes, i, j = [], 0, 0
    while i < len(tok) and j < len(mots_tts):
        tn, sn = _norm(tok[i]), _norm(mots_tts[j]["mot"])
        if tn == sn:
            ii, jj = i + 1, j + 1
        elif tn.startswith(sn):                      # un jeton = plusieurs mots TTS
            acc, jj = sn, j + 1
            while acc != tn and jj < len(mots_tts) and tn.startswith(acc + _norm(mots_tts[jj]["mot"])):
                acc += _norm(mots_tts[jj]["mot"]); jj += 1
            ii = i + 1
            if acc != tn:
                raise SystemExit(f"Alignement impossible près de {tok[i]!r} dans {texte!r}")
        elif sn.startswith(tn):                      # un mot TTS = plusieurs jetons
            acc, ii = tn, i + 1
            while acc != sn and ii < len(tok) and sn.startswith(acc + _norm(tok[ii])):
                acc += _norm(tok[ii]); ii += 1
            jj = j + 1
            if acc != sn:
                raise SystemExit(f"Alignement impossible près de {tok[i]!r} dans {texte!r}")
        else:
            raise SystemExit(f"Alignement impossible : {tok[i]!r} / {mots_tts[j]['mot']!r} dans {texte!r}")
        premier, dernier = mots_tts[j], mots_tts[jj - 1]
        groupes.append({"texte": " ".join(tok[i:ii]), "debut": premier["debut"],
                        "duree": dernier["debut"] + dernier["duree"] - premier["debut"]})
        i, j = ii, jj
    if i != len(tok) or j != len(mots_tts):
        raise SystemExit(f"Alignement incomplet ({i}/{len(tok)} jetons, {j}/{len(mots_tts)} mots TTS) : {texte!r}")
    return groupes


def _fin(m):
    return bool(FIN_PHRASE.search(m["texte"])) or m["texte"].endswith(",")


def sous_titres(mots):
    """Blocs courts coupés sur la ponctuation ; on évite de laisser un ou deux mots orphelins en fin de phrase."""
    blocs, cur = [], []
    for k, m in enumerate(mots):
        cur.append(m)
        long_ = len(" ".join(x["texte"] for x in cur))
        trop_long = long_ >= MAX_LIGNE * 2 - 8
        if trop_long and not _fin(m):
            reste = []
            for x in mots[k + 1:]:
                reste.append(x)
                if _fin(x):
                    break
            if len(reste) <= 2 and long_ + sum(len(x["texte"]) + 1 for x in reste) <= 52:
                continue
        if _fin(m) or trop_long:
            blocs.append(cur)
            cur = []
    if cur:
        blocs.append(cur)
    out = []
    for i, b in enumerate(blocs):
        t0 = b[0]["t0"] - 0.05
        t1 = b[-1]["t1"] + 0.45
        if i + 1 < len(blocs):
            t1 = min(t1, blocs[i + 1][0]["t0"] - 0.06)
        out.append({"t0": max(t0, 0), "t1": t1, "texte": " ".join(x["texte"] for x in b)})
    return out


def deux_lignes(txt):
    if len(txt) <= MAX_LIGNE:
        return txt
    mots = txt.split(" ")
    meilleur, ecart = 1, 10 ** 9
    for k in range(1, len(mots)):
        e = abs(len(" ".join(mots[:k])) - len(" ".join(mots[k:])))
        if e < ecart:
            meilleur, ecart = k, e
    return " ".join(mots[:meilleur]) + "\n" + " ".join(mots[meilleur:])


def fmt_srt(t):
    ms = int(round(t * 1000)); h, ms = divmod(ms, 3600000); m, ms = divmod(ms, 60000); s, ms = divmod(ms, 1000)
    return f"{h:02}:{m:02}:{s:02},{ms:03}"


def remplacer(txt, remp):
    for a, b in (remp or {}).items():
        txt = txt.replace(a, b)
    return txt


def chronologie(spec, dossier):
    debut, scenes, subs = 0.0, [], []
    remp = spec.get("remplacements")
    n = len(spec["scenes"])
    for i, sc in enumerate(spec["scenes"]):
        d = json.loads((dossier / "voix" / f"s{i + 1}.mots.json").read_text(encoding="utf-8"))
        duree = ATTAQUE + d["duree"] + (QUEUE_FINALE if i == n - 1 else sc.get("queue", QUEUE))
        mots = [{"texte": remplacer(g["texte"], remp), "t0": debut + ATTAQUE + g["debut"], "t1": debut + ATTAQUE + g["debut"] + g["duree"]}
                for g in jetons(sc["voix"], d["mots"])]
        subs += sous_titres(mots)
        scenes.append({"debut": debut, "duree": duree, "voix_debut": debut + ATTAQUE, "mots": mots})
        debut += duree
    for s in subs:
        s["affiche"] = deux_lignes(s["texte"])
    tl = {"total": debut, "scenes": scenes, "subs": subs}
    (dossier / "timeline.json").write_text(json.dumps(tl, ensure_ascii=False, indent=1), encoding="utf-8")
    (dossier / "sous-titres.srt").write_text(
        "\n".join(f"{k}\n{fmt_srt(s['t0'])} --> {fmt_srt(s['t1'])}\n{s['affiche']}\n" for k, s in enumerate(subs, 1)),
        encoding="utf-8")
    return tl


def audio(spec, dossier, tl):
    cmd = [FFMPEG, "-y", "-v", "error"]
    for i in range(len(tl["scenes"])):
        cmd += ["-i", str(dossier / "voix" / f"s{i + 1}.mp3")]
    f = []
    for i, s in enumerate(tl["scenes"]):
        f.append(f"[{i}:a]aresample=48000,aformat=channel_layouts=mono,adelay={int(round(s['voix_debut'] * 1000))}:all=1[a{i}]")
    ent = "".join(f"[a{i}]" for i in range(len(tl["scenes"])))
    f.append(f"{ent}amix=inputs={len(tl['scenes'])}:normalize=0,apad=whole_dur={tl['total']:.3f},atrim=0:{tl['total']:.3f}[mix]")
    brut = dossier / "voix-brute.wav"
    subprocess.run(cmd + ["-filter_complex", ";".join(f), "-map", "[mix]", str(brut)], check=True)
    cible = "I=-16:TP=-1.5:LRA=11"
    mes = subprocess.run([FFMPEG, "-v", "info", "-i", str(brut), "-af", f"loudnorm={cible}:print_format=json", "-f", "null", "-"],
                         capture_output=True, text=True).stderr
    m = json.loads(mes[mes.rindex("{"):mes.rindex("}") + 1])
    af = (f"loudnorm={cible}:measured_I={m['input_i']}:measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}:"
          f"measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true")
    subprocess.run([FFMPEG, "-y", "-v", "error", "-i", str(brut), "-af", af, "-ar", "48000", str(dossier / "voix-off.wav")], check=True)
    subprocess.run([FFMPEG, "-y", "-v", "error", "-i", str(dossier / "voix-off.wav"), "-b:a", "192k", str(dossier / "voix-off.mp3")], check=True)
    brut.unlink()


# ---------------------------------------------------------------- données du rendu
def boite(boites, ref):
    """'@cle' ou '@cle1+cle2' (union) -> {x,y,w,h} ; un dict est renvoyé tel quel."""
    if ref is None or isinstance(ref, dict):
        return ref
    bs = [boites[k] for k in ref.lstrip("@").split("+")]
    x0, y0 = min(b["x"] for b in bs), min(b["y"] for b in bs)
    x1, y1 = max(b["x"] + b["w"] for b in bs), max(b["y"] + b["h"] for b in bs)
    return {"x": x0, "y": y0, "w": x1 - x0, "h": y1 - y0}


def donnees(spec, tl):
    cap = RACINE / "sources" / "captures"
    scenes = []
    for sc, t in zip(spec["scenes"], tl["scenes"]):
        s = {**sc, **t}
        if sc["type"] == "shot":
            # Une image par défaut (« image »), qu'un temps peut remplacer (« image » du beat).
            # Les « @clé » se lisent dans « boites » (scène) ou, à défaut, dans le .json voisin de l'image.
            noms = []
            for nom in [sc["image"]] + [b["image"] for b in sc["beats"] if b.get("image")]:
                if nom not in noms:
                    noms.append(nom)
            imgs, boites_de = [], {}
            for nom in noms:
                png = cap / nom
                w, h = Image.open(png).size
                js = cap / (sc["boites"] if nom == sc["image"] and sc.get("boites") else Path(nom).with_suffix(".json").name)
                bx = json.loads(js.read_text(encoding="utf-8")) if js.exists() else {}
                ech = bx.pop("_echelle", 3)          # px d'image par px CSS (3 pour les captures anciennes)
                imgs.append({"url": png.as_uri(), "W0": w / ech, "H0": h / ech})
                boites_de[nom] = {k: v for k, v in bx.items() if v}
            s["imgs"] = imgs
            s["depart"] = boite(boites_de[sc["image"]], sc.get("depart"))
            s["beats"] = []
            for b in sc["beats"]:
                nom = b.get("image", sc["image"])
                s["beats"].append({**b, "img": noms.index(nom), "cadre": boite(boites_de[nom], b["cadre"]),
                                   "mise": boite(boites_de[nom], b.get("mise"))})
        scenes.append(s)
    return {
        "fps": FPS, "total": tl["total"], "scenes": scenes, "subs": tl["subs"], "lien": spec["lien"],
        "zoomMax": spec.get("zoomMax", 2.6),
        "fichiers": {"logo": (FACEBOOK / "sources" / "logo-vertical-fr.svg").as_uri(),
                     "icone": (FACEBOOK / "sources" / "icon-dark.svg").as_uri()},
    }


def ouvrir(p, data, surech=1):
    """surech : l'animation est photographiée à surech fois la définition (2 = 2160 x 3840), puis réduite
    en 1080 x 1920 par un filtre lanczos : contours et textes des captures plus nets, moins de scintillement
    pendant les mouvements de caméra que la réduction faite par le navigateur."""
    nav = p.chromium.launch()
    page = nav.new_page(viewport={"width": 1080, "height": 1920}, device_scale_factor=surech)
    page.on("pageerror", lambda e: print("ERREUR PAGE :", e))
    page.add_init_script("window.DATA = " + json.dumps(data, ensure_ascii=False))
    page.goto((RACINE / "outils" / "rendu" / "reels.html").as_uri())
    page.evaluate("window.pret")
    page.wait_for_timeout(400)
    return nav, page


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("spec")
    ap.add_argument("--images", nargs="*", type=float)
    ap.add_argument("--refaire-voix", action="store_true")
    ap.add_argument("--surech", type=int, default=2, help="suréchantillonnage du rendu (1 = rendu direct, plus rapide)")
    ap.add_argument("--crf", type=int, default=12, help="qualité x264 (plus bas = plus fidèle et plus lourd)")
    a = ap.parse_args()
    spec = json.loads(Path(a.spec).read_text(encoding="utf-8"))
    dossier = RACINE / "sources" / spec["id"]
    dossier.mkdir(parents=True, exist_ok=True)
    faire_voix(spec, dossier, a.refaire_voix)
    tl = chronologie(spec, dossier)
    data = donnees(spec, tl)
    print(f"durée {tl['total']:.2f}s, {len(tl['subs'])} sous-titres")
    if a.images:
        sortie = dossier / "apercus"
        sortie.mkdir(exist_ok=True)
        with sync_playwright() as p:
            nav, page = ouvrir(p, data, a.surech)
            for t in a.images:
                page.evaluate(f"render({t})")
                im = Image.open(io.BytesIO(page.screenshot(type="png")))
                if im.size != (1080, 1920):
                    im = im.resize((1080, 1920), Image.LANCZOS)
                im.save(sortie / f"t_{t:06.2f}.png")
            nav.close()
        print("aperçus :", sortie)
        return
    audio(spec, dossier, tl)
    n = int(round(tl["total"] * FPS))
    sortie = RACINE / spec["sortie"]
    cmd = [FFMPEG, "-y", "-v", "error", "-f", "image2pipe", "-framerate", str(FPS), "-vcodec", "png", "-i", "-",
           "-i", str(dossier / "voix-off.wav"), "-map", "0:v", "-map", "1:a",
           # réduction lanczos, puis légère accentuation de la luminance (textes des captures plus nets à l'écran)
           "-vf", "scale=1080:1920:flags=lanczos+accurate_rnd+full_chroma_int,unsharp=5:5:0.4:5:5:0",
           "-c:v", "libx264", "-preset", "slow", "-crf", str(a.crf), "-tune", "animation",
           "-pix_fmt", "yuv420p", "-r", str(FPS), "-profile:v", "high",
           "-movflags", "+faststart", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "1",
           "-t", f"{tl['total']:.3f}", str(sortie)]
    with sync_playwright() as p:
        nav, page = ouvrir(p, data, a.surech)
        ff = subprocess.Popen(cmd, stdin=subprocess.PIPE)
        for i in range(n):
            page.evaluate(f"render({i / FPS:.5f})")
            ff.stdin.write(page.screenshot(type="png"))
            if i % 200 == 0:
                print(f"image {i}/{n}", flush=True)
        ff.stdin.close(); ff.wait(); nav.close()
    print("écrit :", sortie)


main()
