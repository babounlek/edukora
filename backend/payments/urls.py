from django.urls import path

from . import views, views_cadeaux

app_name = "payments"

urlpatterns = [
    path("config/", views.payment_config, name="config"),
    path("initiate/", views.initiate_payment, name="initiate"),
    path("status/<int:transaction_id>/", views.check_payment_status, name="status"),
    path("en-cours/", views.payment_en_cours, name="en-cours"),
    path("mine/", views.list_my_transactions, name="mine"),
    path("manual/methods/", views.list_manual_payment_methods, name="manual-methods"),
    path("manual/declare/", views.declare_manual_payment, name="manual-declare"),
    path("manual/mine/", views.list_my_manual_payments, name="manual-mine"),
    # Offrir des mois à un élève (voir payments.cadeaux).
    path("cadeaux/acheter/", views_cadeaux.acheter_cadeau, name="cadeau-acheter"),
    path("cadeaux/mine/", views_cadeaux.mes_cadeaux, name="cadeau-mine"),
    path("cadeaux/<int:code_id>/nouveau-code/", views_cadeaux.nouveau_code, name="cadeau-nouveau-code"),
    path("cadeaux/consulter/<str:code>/", views_cadeaux.consulter_cadeau, name="cadeau-consulter"),
    path("cadeaux/activer/", views_cadeaux.activer_cadeau, name="cadeau-activer"),
]
