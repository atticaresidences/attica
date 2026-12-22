/* ============================================================
 *  Attica Résidences — Configuration publique du front-end
 *  ------------------------------------------------------------
 *  Projet Supabase « AR Check-in hotel (Zurich) » (eu-central-2, Suisse)
 *  depuis le 22.12.2026 (avant : projet Irlande lmcvmvmhyvoizdgnqhfm).
 *  La clé "anon" est PUBLIQUE par conception : la sécurité repose sur
 *  les règles RLS (voir backend/schema_baux_zurich.sql). Ne mettez JAMAIS
 *  ici la clé "service_role".
 * ============================================================ */
window.ATTICA_CONFIG = {
  // URL du projet (Supabase → Settings → API → Project URL)
  SUPABASE_URL: "https://kgaqvahylwbijpmzkhpw.supabase.co",

  // Clé publique "anon" (legacy, format JWT : requise par la vérification JWT de la fonction)
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtnYXF2YWh5bHdiaWpwbXpraHB3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc4NjYyMzQsImV4cCI6MjExMzQ0MjIzNH0.18_F4hLh8FqBv4nVfxDhfXlXouoqmpVYmV-ZoFblFrg",

  // Endpoint de l'Edge Function de réception des formulaires
  // = <SUPABASE_URL>/functions/v1/submit-application-baux
  SUBMIT_ENDPOINT: "https://kgaqvahylwbijpmzkhpw.supabase.co/functions/v1/submit-application-baux",

  // Noms de la table et du bucket (préfixés baux_ dans le projet Zurich partagé)
  TABLE: "baux_applications",
  BUCKET: "baux-applications",
};
