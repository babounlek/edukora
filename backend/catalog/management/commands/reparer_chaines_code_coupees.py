import json

from django.apps import apps
from django.core.management.base import BaseCommand

from catalog.ingestion_repairs import _repair_newlines_in_code_strings

APPS = ("catalog", "quiz", "inedit", "fiches", "memos", "programme")


def _extraits(avant, apres, contexte=60):
    """Les passages modifiés, pour relire la simulation : (avant, après) autour de chaque différence."""
    if not isinstance(avant, str):
        avant, apres = json.dumps(avant, ensure_ascii=False), json.dumps(apres, ensure_ascii=False)
    extraits = []
    i = j = 0
    while i < len(avant) and j < len(apres):
        if avant[i] == apres[j]:
            i += 1
            j += 1
            continue
        # Une réparation remplace un saut de ligne par les deux caractères « \n ».
        debut = max(0, i - contexte)
        extraits.append((avant[debut : i + contexte], apres[debut : j + contexte + 1]))
        i += 1
        j += 2
    return extraits


class Command(BaseCommand):
    help = (
        "Remet le \\n perdu des chaînes de code (printf(\"\\nNom\"), '\\n') que l'ingestion a lu comme un vrai saut "
        "de ligne, dans le contenu DÉJÀ en base - voir catalog.ingestion_repairs._repair_newlines_in_code_strings, "
        "la même réparation que l'ingestion applique désormais. Simulation par défaut ; --apply écrit."
    )

    def add_arguments(self, parser):
        parser.add_argument("--apply", action="store_true", help="Écrit les corrections (sinon simulation).")
        parser.add_argument("--details", action="store_true", help="Affiche chaque passage modifié, avant et après.")

    def handle(self, *args, **options):
        apply = options["apply"]
        rows = 0
        per_model = {}
        for model in apps.get_models():
            if model._meta.app_label not in APPS:
                continue
            names = [
                f.name for f in model._meta.get_fields()
                if getattr(f, "concrete", False) and f.get_internal_type() in ("TextField", "JSONField")
            ]
            if not names:
                continue
            # _base_manager : les managers « visibles » masquent les brouillons et dépubliés, à réparer aussi.
            manager = model._base_manager
            for obj in manager.all().only("pk", *names).iterator(chunk_size=500):
                updates = {}
                for name in names:
                    value = getattr(obj, name)
                    if not value:
                        continue
                    fixed, changed = _repair_newlines_in_code_strings(value)
                    if changed:
                        updates[name] = fixed
                        if options["details"]:
                            for avant, apres in _extraits(value, fixed):
                                self.stdout.write(f"--- {model._meta.label} {obj.pk} {name}")
                                self.stdout.write(f"AVANT {avant!r}")
                                self.stdout.write(f"APRÈS {apres!r}")
                if not updates:
                    continue
                rows += 1
                per_model[model._meta.label] = per_model.get(model._meta.label, 0) + 1
                if apply:
                    # update() : pas d'auto_now, pas de signaux - le contenu réparé n'est pas une modification éditoriale.
                    manager.filter(pk=obj.pk).update(**updates)

        verbe = "corrigées" if apply else "à corriger (simulation, --apply pour écrire)"
        self.stdout.write(f"{rows} ligne(s) {verbe}")
        self.stdout.write(json.dumps(per_model, ensure_ascii=False, indent=1))
