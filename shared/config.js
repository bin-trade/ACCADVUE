/* ACCAD PERCEPTION — configuration commune aux trois interfaces. Aucun secret ici : ce fichier est public. */
window.ACCAD_CONFIG = Object.freeze({
  // URL de déploiement de l'application web Apps Script (se termine par /exec). Voir docs/DEPLOIEMENT.md.
  apiUrl: 'https://script.google.com/macros/s/AKfycby9euCbTb9hng-yRp0XiuF1vJoGeiB0P7rPRs1MBOOC6cw6Mwf2Ro_Cv_MozBK7hyKn/exec',
  appVersion: '1.0.0',
  // DÉCISION MÉTIER À CONFIRMER : le classeur ne précise pas la devise de la colonne PRIX.
  devise: 'USD',
  // En-tête propre à ACCAD PERCEPTION, sans référence institutionnelle externe.
  receiptHeader: ['République démocratique du Congo', 'Province du Nord-Kivu', 'Contribution ACCAD', 'Bureau de Kasindi (617B)'],
  // Au-delà, la copie locale est signalée comme ancienne (vérification hors ligne).
  staleCopyHours: 24,
  dashboardSyncSeconds: 60
});
