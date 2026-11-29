from django.db import migrations, models

import memos.models


class Migration(migrations.Migration):

    dependencies = [
        ('memos', '0002_fiches_de_methode'),
    ]

    operations = [
        migrations.AddField(
            model_name='memo',
            name='figure_exemple',
            field=models.TextField(blank=True, help_text="La figure de l'exemple : un SVG autonome (facultatif).", validators=[memos.models.valider_figure]),
        ),
        migrations.AddField(
            model_name='memo',
            name='figure_exercice',
            field=models.TextField(blank=True, help_text="La figure de l'exercice « À toi » : un SVG autonome (facultatif).", validators=[memos.models.valider_figure]),
        ),
    ]
