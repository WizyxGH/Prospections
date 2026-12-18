"""Tests de non-régression pour la catégorisation métier (JOB_TAXONOMY / getOfferTags)."""
import json
import shutil
import subprocess
import sys
import unittest
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
_CORE_DIR = str(ROOT_DIR / "core")
if _CORE_DIR not in sys.path:
    sys.path.insert(0, _CORE_DIR)
RADAR_TS = ROOT_DIR / "frontend" / "src" / "lib" / "radar.ts"


@unittest.skipUnless(shutil.which("node"), "Node.js requis pour tester radar.ts")
class TaxonomyTest(unittest.TestCase):
    def _classify(self, offers):
        script = (
            f'import {{ getOfferTags }} from "{RADAR_TS.as_uri()}";\n'
            'let raw = "";\n'
            'for await (const c of process.stdin) raw += c;\n'
            'const items = JSON.parse(raw);\n'
            'const out = items.map(o => getOfferTags(o).metierTags.map(t => t.key));\n'
            'process.stdout.write(JSON.stringify(out));\n'
        )
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-"],
            input=json.dumps(offers),
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=15,
            check=True,
            env={**__import__("os").environ},
        ) if False else subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            input=json.dumps(offers),
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=15,
            check=True,
        )
        return json.loads(res.stdout)

    def test_no_false_positives_on_tricky_titles(self):
        cases = [
            {"title": "Technicien Monteur Pneumatiques Poids Lourds H/F", "summary": ""},
            {"title": "Animatrice Makeup H/F", "summary": ""},
            {"title": "Alternance - Vendeur·se Bubble Tea H/F", "summary": ""},
            {"title": "Fleuriste (H/F)", "summary": "Entreprise en vue d'expansion, réactivité et curiosité"},
            {"title": "Graphiste Digital H/F", "summary": "Notions en montage vidéo et site web appréciées"},
            {"title": "Monteur Vidéo After Effects H/F", "summary": ""},
            {"title": "Serveur / Chef de rang H/F", "summary": ""},
            {"title": "Boulanger Pâtissier H/F", "summary": ""},
            {"title": "Coach Sportif / Éducateur Sportif H/F", "summary": ""},
            {"title": "Cardiologue H/F - Nice 06", "summary": ""},
            {"title": "Pédodontiste / Ophtalmologue H/F", "summary": ""},
            {"title": "Commercial Sédentaire H/F", "summary": ""},
            {"title": "Reconversion Bienvenue - Commercial Sédentaire en Assurances H/F", "summary": ""},
            {"title": "Orthoprothésiste sur mesure (H/F) - CDI", "summary": ""},
            {"title": "Orthopédiste-Orthésiste / Podologue H/F", "summary": ""},
            {"title": "Orthoptiste H/F", "summary": ""},
            {"title": "Médiateur culturel / Chargé de billetterie H/F", "summary": ""},
            {"title": "Conseiller en Gestion de Patrimoine Indépendant H/F", "summary": ""},
            {"title": "Toiletteur H/F", "summary": ""},
            {"title": "Croupier H/F", "summary": ""},
            {"title": "Animatrice makeup artist H/F", "summary": ""},
            {"title": "Ambassadrice - Ambassadeur Beauté en Parfumerie H/F", "summary": ""},
            {"title": "Employé / Employée d'institut de beauté (H/F)", "summary": ""},
            {"title": "Conseiller Médico- Technique H/F (H/F)", "summary": ""},
            {"title": "Agent de surveillance et télésurveillance H/F", "summary": ""},
            {"title": "Juriste Droit Social / Formaliste H/F", "summary": ""},
            {"title": "Conducteur de travaux BTP H/F", "summary": ""},
            {"title": "Chauffeur Livreur VL / SPL H/F", "summary": ""},
            {"title": "Cariste CACES 3 / Magasinier H/F", "summary": ""},
            {"title": "Travailleur social / CESF H/F", "summary": ""},
            {"title": "Architecte IA H/F", "summary": ""},
            {"title": "Architecte Logiciel / Cloud H/F", "summary": ""},
            {"title": "Architecte Réseau / Cybersécurité H/F", "summary": ""},
            {"title": "Architecte DPLG / Bâtiment H/F", "summary": ""},
            {"title": "Preparateur de Commandes E-Commerce - CDD H/F", "summary": ""},
            {"title": "Professeur de Sciences Economiques Soc.Ses pour Cours Particuliers H/F", "summary": ""},
            {"title": "Auditeur Technique Ascenseurs H/F", "summary": ""},
            {"title": "Technicien Télécommunications H/F", "summary": ""},
            {"title": "Conducteur de presse hydraulique H/F", "summary": ""},
            {"title": "CDD Développeur de Territoire Don du Sang Alpes Maritimes H/F", "summary": ""},
            {"title": "Vendeur Rayon Sport H/F", "summary": ""},
            {"title": "Réceptionniste Club Fitness H/F", "summary": ""},
        ]
        tags = self._classify(cases)
        self.assertIn("industrie", tags[0])
        self.assertNotIn("video", tags[0])

        self.assertNotIn("nocode", tags[1])
        self.assertNotIn("nocode", tags[2])

        self.assertIn("agri", tags[3])
        self.assertNotIn("esthetique", tags[3])
        self.assertNotIn("dev", tags[3])

        # Titre prioritaire : Graphiste ne doit pas être pollué par la description
        self.assertEqual(tags[4], ["da"])

        self.assertIn("video", tags[5])
        self.assertIn("restauration", tags[6])
        self.assertIn("boulangerie", tags[7])
        self.assertIn("sport", tags[8])
        self.assertIn("medical", tags[9])
        self.assertIn("medical", tags[10])
        self.assertEqual(tags[11], ["commercial"])
        self.assertNotIn("medical", tags[12])
        self.assertNotIn("ecom", tags[12])
        self.assertIn("medical", tags[13])
        self.assertIn("medical", tags[14])
        self.assertIn("medical", tags[15])
        self.assertIn("event", tags[16])
        self.assertNotIn("event", tags[17])
        self.assertIn("banque", tags[17])
        self.assertIn("animalier", tags[18])
        self.assertIn("accueil_billetterie", tags[19])
        self.assertIn("esthetique", tags[20])
        self.assertIn("esthetique", tags[21])
        self.assertIn("esthetique", tags[22])
        self.assertEqual(self._classify([{"title": "Coiffeur / Coiffeuse H/F", "summary": ""}, {"title": "Barber (H/F)", "summary": ""}]), [["coiffure"], ["coiffure"]])
        self.assertEqual(
            self._classify([
                {"title": "Pilote de Chasse H/F", "summary": ""},
                {"title": "Spécialiste drone H/F", "company": "ARMEE DE L'AIR ET DE L'ESPACE", "summary": ""},
                {"title": "Agent d'état civil Mairie de Nice", "summary": ""},
            ]),
            [["defense"], ["defense"], ["service_public"]],
        )
        self.assertIn("medical", tags[23])
        self.assertIn("surete", tags[24])
        self.assertIn("juridique", tags[25])
        self.assertIn("btp", tags[26])
        self.assertNotIn("transport", tags[26])
        self.assertIn("transport", tags[27])
        self.assertIn("logistique", tags[28])
        self.assertIn("travail_social", tags[29])
        self.assertEqual(tags[30], ["data"])
        self.assertEqual(tags[31], ["dev"])
        self.assertEqual(tags[32], ["it_support"])
        self.assertEqual(tags[33][0], "btp_etudes")
        self.assertEqual(tags[34], ["logistique"])
        self.assertEqual(tags[35], ["education"])
        self.assertNotIn("it_support", tags[35])
        self.assertEqual(tags[36], ["btp_elec_cvc"])
        self.assertNotIn("banque", tags[36])
        self.assertIn("it_support", tags[37])
        self.assertNotIn("comm", tags[37])
        self.assertNotIn("comm", tags[38])
        self.assertEqual(tags[39], ["commercial"])
        self.assertNotIn("dev", tags[39])
        self.assertNotIn("sport", tags[40])
        self.assertNotIn("sport", tags[41])

    def test_license_type_detection(self):
        script = (
            f'import {{ getOfferTags }} from "{RADAR_TS.as_uri()}";\n'
            'let raw = "";\n'
            'for await (const c of process.stdin) raw += c;\n'
            'const items = JSON.parse(raw);\n'
            'const out = items.map(o => {\n'
            '  const t = getOfferTags(o);\n'
            '  return { licenseKey: t.licenseKey, labels: t.reqTags.map(r => r.label) };\n'
            '});\n'
            'process.stdout.write(JSON.stringify(out));\n'
        )
        cases = [
            {"title": "Chauffeur SPL H/F", "summary": "Permis CE et FIMO à jour", "certifications": ""},
            {"title": "Conducteur de car H/F", "summary": "Permis D obligatoire", "certifications": ""},
            {"title": "Technicien itinérant H/F", "summary": "Véhiculé pour déplacements quotidiens", "certifications": ""},
        ]
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            input=json.dumps(cases),
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=15,
            check=True,
        )
        out = json.loads(res.stdout)
        self.assertEqual(out[0]["licenseKey"], "required")
        self.assertIn("Permis CE requis", out[0]["labels"])
        self.assertIn("FIMO / FCO", out[0]["labels"])
        self.assertEqual(out[1]["licenseKey"], "required")
        self.assertIn("Permis D requis", out[1]["labels"])
        self.assertEqual(out[2]["licenseKey"], "required")
        self.assertIn("Permis requis", out[2]["labels"])

    def test_consultation_scoring(self):
        script = (
            f'import {{ applyConsultationScoring }} from "{RADAR_TS.as_uri()}";\n'
            'const offers = [\n'
            '  { title: "UI/UX Designer H/F", company: "Studio Alpha", url: "https://a/1", score: 60, status: "nouveau" },\n'
            '  { title: "Product Designer Figma H/F", company: "Studio Alpha", url: "https://a/2", score: 60, status: "nouveau" },\n'
            '  { title: "Maçon coffreur H/F", company: "BTP Sud", url: "https://b/1", score: 60, status: "nouveau" },\n'
            '  { title: "UI/UX Designer Expiré", company: "Studio Alpha", url: "https://a/3", score: 50, status: "expiré" },\n'
            '];\n'
            'const viewed = new Set(["https://a/1"]);\n'
            'const scored = applyConsultationScoring(offers, viewed);\n'
            'process.stdout.write(JSON.stringify(scored.map(o => o.score)));\n'
        )
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        scores = json.loads(res.stdout)
        self.assertGreater(scores[1], 60)
        self.assertEqual(scores[2], 60)
        self.assertEqual(scores[3], 50)

    def test_director_experience_inference(self):
        script = (
            f'import {{ getOfferMinExperienceYears }} from "{RADAR_TS.as_uri()}";\n'
            'const cases = [\n'
            '  { title: "Directeur Général / VP H/F", summary: "" },\n'
            '  { title: "Directeur d\'Agence H/F", summary: "" },\n'
            '  { title: "Directeur Adjoint H/F", summary: "" },\n'
            '  { title: "Directeur de Magasin H/F", summary: "2 ans d\'expérience" },\n'
            '  { title: "Stage Assistant Directeur H/F", summary: "" },\n'
            '];\n'
            'process.stdout.write(JSON.stringify(cases.map(getOfferMinExperienceYears)));\n'
        )
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        self.assertEqual(json.loads(res.stdout), [None, None, None, 2, 0])
        import recherche
        self.assertEqual(recherche.title_adjustment("Directeur d'Agence H/F"), -15)
        self.assertEqual(recherche.title_adjustment("Directeur Adjoint H/F"), -8)

    def test_screen_vs_noscreen_classification(self):
        script = (
            f'import {{ getOfferTags }} from "{RADAR_TS.as_uri()}";\n'
            'let raw = "";\n'
            'for await (const c of process.stdin) raw += c;\n'
            'const items = JSON.parse(raw);\n'
            'process.stdout.write(JSON.stringify(items.map(o => getOfferTags(o).screenKey)));\n'
        )
        cases = [
            {"title": "Maçon coffreur H/F", "summary": ""},
            {"title": "Coiffeur / Coiffeuse H/F", "summary": ""},
            {"title": "Infirmier DE H/F", "summary": ""},
            {"title": "Preparateur de Commandes E-Commerce - CDD H/F", "summary": ""},
            {"title": "Vendeur en boutique informatique H/F", "summary": "Vente de PC et logiciels"},
            {"title": "Commercial Terrain B2B H/F", "summary": "Prospection terrain"},
            {"title": "UI/UX Designer H/F", "summary": "Figma"},
            {"title": "Comptable Général H/F", "summary": ""},
            {"title": "Dessinateur Projeteur BIM H/F", "summary": "BTP AutoCAD Revit"},
            {"title": "Commercial Sédentaire H/F", "summary": ""},
            {"title": "Professeur d'anglais à distance H/F", "summary": "Cours en ligne"},
        ]
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            input=json.dumps(cases),
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        self.assertEqual(
            json.loads(res.stdout),
            [
                "noscreen",  # Maçon
                "noscreen",  # Coiffeur
                "noscreen",  # Infirmier
                "noscreen",  # Preparateur de Commandes E-Commerce
                "noscreen",  # Vendeur en boutique informatique
                "noscreen",  # Commercial Terrain
                "screen",    # UI/UX Designer
                "screen",    # Comptable
                "screen",    # Dessinateur Projeteur BIM
                "screen",    # Commercial Sédentaire
                "screen",    # Professeur à distance
            ],
        )

    def test_independant_contract_classification(self):
        script = (
            f'import {{ getContractBadgeInfo }} from "{RADAR_TS.as_uri()}";\n'
            'let raw = "";\n'
            'for await (const c of process.stdin) raw += c;\n'
            'const items = JSON.parse(raw);\n'
            'process.stdout.write(JSON.stringify(items.map(o => getContractBadgeInfo(o).key)));\n'
        )
        cases = [
            {"title": "RECRUTEUR INDÉPENDANT (H/F)", "contract": "interim", "summary": ""},
            {"title": "Entrepreneur - Créez votre Entreprise de Rénovation Btob en Franchise H/F", "contract": "cdi", "summary": ""},
            {"title": "Agent Commercial en Immobilier F/H", "contract": "", "summary": ""},
            {"title": "Apporteur d'Affaires - BTP H/F", "contract": "local", "summary": ""},
            {"title": "Responsable d'agence d'intérim digitale en Freelance (H/F)", "contract": "", "summary": ""},
            {"title": "Ambassadeur / Ambassadrice bien-être, santé & lifestyle – Télétravail", "contract": "cdi", "summary": ""},
            {"title": "Kfc Nice Lingostière - Manager H/F", "contract": "cdi", "summary": "Franchise KFC"},
        ]
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            input=json.dumps(cases),
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        self.assertEqual(
            json.loads(res.stdout),
            ["interim", "cdi", "independant", "independant", "interim", "cdi", "cdi"],
        )

    def test_backend_detect_contract_no_false_freelance(self):
        from sources.http import detect_contract

        self.assertEqual(
            detect_contract(
                "Conseiller Clientèle H/F",
                "CDI Contrat à Durée Indéterminée prestation de garde d'enfants",
                "cdi",
            ),
            "cdi",
        )
        self.assertEqual(
            detect_contract(
                "Commercial Terrain B2b - Secteur de l'Énergie H/F",
                "uptoo nice - 06 cdi 50 000 - 70 000 € / an",
                "cdi",
            ),
            "cdi",
        )
        self.assertEqual(
            detect_contract(
                "Assistant administratif H/F",
                "nice - 06 cdd 6 mois 2 100 € / mois",
                "cdi",
            ),
            "cdd",
        )

    def test_multi_lang_and_license_filters(self):
        script = (
            f'import {{ getOfferTags, matchesLangFilter, matchesLicenseFilter }} from "{RADAR_TS.as_uri()}";\n'
            'const o1 = getOfferTags({ title: "Réceptionniste Bilingue Italien / Anglais H/F", summary: "Permis B souhaité" });\n'
            'const o2 = getOfferTags({ title: "Cariste CACES 3 H/F", summary: "Entrepôt Nice" });\n'
            'const o3 = getOfferTags({ title: "Comptable Général H/F", summary: "" });\n'
            'process.stdout.write(JSON.stringify({\n'
            '  o1Langs: o1.langKeys,\n'
            '  o1MatchItOnly: matchesLangFilter(o1, ["it"]),\n'
            '  o1MatchItEn: matchesLangFilter(o1, ["fr_only", "it", "en"]),\n'
            '  o1MatchFrOnly: matchesLangFilter(o1, ["fr_only"]),\n'
            '  o3MatchFrOnly: matchesLangFilter(o3, ["fr_only"]),\n'
            '  o3MatchFrEn: matchesLangFilter(o3, ["fr_only", "en"]),\n'
            '  o1Lic: o1.licenseKeys,\n'
            '  o2Lic: o2.licenseKeys,\n'
            '  o2MatchCaces: matchesLicenseFilter(o2, ["caces"]),\n'
            '  o3MatchNone: matchesLicenseFilter(o3, ["none"]),\n'
            '}));\n'
        )
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        data = json.loads(res.stdout)
        self.assertIn("it", data["o1Langs"])
        self.assertIn("en", data["o1Langs"])
        self.assertFalse(data["o1MatchItOnly"])
        self.assertTrue(data["o1MatchItEn"])
        self.assertFalse(data["o1MatchFrOnly"])
        self.assertTrue(data["o3MatchFrOnly"])
        self.assertTrue(data["o3MatchFrEn"])
        self.assertIn("b", data["o1Lic"])
        self.assertIn("caces", data["o2Lic"])
        self.assertTrue(data["o2MatchCaces"])
        self.assertTrue(data["o3MatchNone"])

    def test_language_optional_level_and_bilingue(self):
        import web
        script = (
            f'import {{ getOfferTags, matchesLangFilter }} from "{RADAR_TS.as_uri()}";\n'
            'const optEn = getOfferTags({ title: "Développeur Web H/F", summary: "Anglais technique apprécié (un plus)." });\n'
            'const preLvl = getOfferTags({ title: "Chef de Projet H/F", summary: "Bon niveau d\'anglais requis." });\n'
            'const bilIt = getOfferTags({ title: "Vendeur Bilingue Italien / Français H/F", summary: "" });\n'
            'process.stdout.write(JSON.stringify({\n'
            '  optEnLangs: optEn.langKeys,\n'
            '  optEnReq: optEn.requiredLangKeys,\n'
            '  optEnMatchFrOnly: matchesLangFilter(optEn, ["fr_only"]),\n'
            '  optEnMatchEn: matchesLangFilter(optEn, ["en"]),\n'
            '  preLvlTags: preLvl.reqTags.map(t => t.label),\n'
            '  bilItLangs: bilIt.langKeys,\n'
            '}));\n'
        )
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        data = json.loads(res.stdout)
        self.assertEqual(data["optEnLangs"], ["en"])
        self.assertEqual(data["optEnReq"], [])
        self.assertTrue(data["optEnMatchFrOnly"])
        self.assertTrue(data["optEnMatchEn"])
        self.assertTrue(any("Anglais (Bon Niveau)" in lbl for lbl in data["preLvlTags"]), data["preLvlTags"])
        self.assertEqual(data["bilItLangs"], ["it"])

        flags_opt = json.loads(web._compute_offer_flags_json({"title": "Développeur Web H/F", "summary": "Anglais apprécié (un plus)."}))
        self.assertEqual(flags_opt.get("lang_opt"), ["en"])
        self.assertNotIn("lang", flags_opt)
        flags_req = json.loads(web._compute_offer_flags_json({"title": "Réceptionniste Bilingue Italien / Anglais H/F", "summary": "Permis B souhaité"}))
        self.assertEqual(sorted(flags_req.get("lang", [])), ["en", "it"])
        self.assertNotIn("lang_opt", flags_req)

    def test_weekly_hours_ignores_hourly_rate_and_clock_times(self):
        script = (
            f'import {{ getOfferWeeklyHours }} from "{RADAR_TS.as_uri()}";\n'
            'const h1 = getOfferWeeklyHours({ title: "Employé polyvalent H/F", summary: "12,71 € de l\'heure · accueil de 9h à 13h", rate: "13 €/h" });\n'
            'const h2 = getOfferWeeklyHours({ title: "Vendeur 35h H/F", summary: "Durée hebdomadaire : 35h00" });\n'
            'process.stdout.write(JSON.stringify({ h1, h2 }));\n'
        )
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        data = json.loads(res.stdout)
        self.assertIsNone(data["h1"])
        self.assertEqual(data["h2"], 35)

    def test_campanile_smartrecruiters_dedupe(self):
        script = (
            f'import {{ deduplicateOffers }} from "{RADAR_TS.as_uri()}";\n'
            'const res = deduplicateOffers([\n'
            '  { url: "https://fr.linkedin.com/jobs/view/1", title: "FR - CA - Chargé d\'accueil et de services hôteliers - H/F", company: "Campanile", location: "Nice", source: "LinkedIn" },\n'
            '  { url: "https://jobs.smartrecruiters.com/LouvreHotelsGroup/2", title: "Chargé d\'accueil et de services hôteliers H/F", company: "Louvre Hotels Group", location: "Nice", source: "Site Carrière" },\n'
            ']);\n'
            'process.stdout.write(JSON.stringify({ count: res.length, source: res[0]?.source }));\n'
        )
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        data = json.loads(res.stdout)
        self.assertEqual(data["count"], 1)
        self.assertEqual(data["source"], "Site Carrière")

    def test_effective_hourly_rate_accounts_for_weekly_hours(self):
        script = (
            f'import {{ getOfferEffectiveHourlyRate }} from "{RADAR_TS.as_uri()}";\n'
            'const h20 = getOfferEffectiveHourlyRate({ title: "Employé 20h H/F", rate: "1 800 €/mois", summary: "20h hebdo" });\n'
            'const h35 = getOfferEffectiveHourlyRate({ title: "Employé 35h H/F", rate: "2 000 €/mois", summary: "35h hebdo" });\n'
            'const h42 = getOfferEffectiveHourlyRate({ title: "Employé 42h H/F", rate: "2 200 €/mois", summary: "42h hebdo" });\n'
            'process.stdout.write(JSON.stringify({ h20, h35, h42 }));\n'
        )
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        data = json.loads(res.stdout)
        self.assertGreater(data["h20"], data["h35"])
        self.assertGreater(data["h35"], data["h42"])

    def test_serpapi_nice_only_and_quota_guard(self):
        import os
        from unittest.mock import patch
        from sources import aggregators

        old_key = os.environ.get("SERPAPI_API_KEY")
        os.environ["SERPAPI_API_KEY"] = "dummy-key"
        try:
            self.assertEqual(aggregators.google_jobs_serpapi("local", "Toulon"), [])
            self.assertEqual(aggregators.google_jobs_serpapi("local", "Saintes"), [])

            class _Resp:
                def __init__(self, payload):
                    self._p = payload
                def json(self):
                    return self._p

            calls = []
            def _fake_get(url, params=None, **kw):
                calls.append(dict(params or {}))
                if len(calls) == 1:
                    return _Resp({
                        "jobs_results": [{"title": "Vendeur H/F", "company_name": "A", "share_link": "https://a/1"}],
                        "serpapi_pagination": {"next_page_token": "tok2"},
                    })
                return _Resp({
                    "jobs_results": [{"title": "Caissier H/F", "company_name": "B", "share_link": "https://b/2"}],
                })

            state_box = {}
            with patch("sources.aggregators._get", side_effect=_fake_get), \
                 patch("storage.get_app_state", side_effect=lambda k, d=None: state_box.get(k, d)), \
                 patch("storage.set_app_state", side_effect=lambda k, v: state_box.__setitem__(k, v)):
                out = aggregators.google_jobs_serpapi("local", "Nice")
                self.assertEqual(len(out), 2)
                self.assertEqual(len(calls), 2)
                self.assertEqual(calls[1].get("next_page_token"), "tok2")
                self.assertEqual(state_box["serpapi_quota"]["count"], 2)
                # Second call within 24h must be skipped
                self.assertEqual(aggregators.google_jobs_serpapi("local", "Nice"), [])
                self.assertEqual(len(calls), 2)
        finally:
            if old_key is None:
                os.environ.pop("SERPAPI_API_KEY", None)
            else:
                os.environ["SERPAPI_API_KEY"] = old_key

    def test_permis_de_construire_not_permis_de(self):
        import web
        from core import offer_enrichment
        flags = json.loads(web._compute_offer_flags_json({
            "title": "Conseiller de vente H/F",
            "company": "Brico Dépôt",
            "details_snippet": "Chez Brico Dépôt, vous avez le permis de construire ! Le CACES est un +.",
        }))
        self.assertNotIn("de", flags.get("lic", []))
        self.assertNotIn("caces", flags.get("lic", []))
        reqs = offer_enrichment.extract_requirements({
            "title": "Equipier Logistique H/F",
            "details": "Le CACES 1 3 5 est un + pour ce poste.",
        })
        self.assertNotIn("CACES", reqs.get("certifications", ""))

        script = (
            f'import {{ getOfferTags }} from "{RADAR_TS.as_uri()}";\n'
            'const tags = getOfferTags({ title: "Equipier Logistique H/F", certifications: "CACES", details_snippet: "Le CACES est un + pour ce poste." });\n'
            'process.stdout.write(JSON.stringify({ licenseKey: tags.licenseKey, reqTags: tags.reqTags }));\n'
        )
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        data = json.loads(res.stdout)
        self.assertEqual(data["licenseKey"], "no")
        self.assertFalse(any("CACES" in t.get("label", "") for t in data["reqTags"]))

    def test_jooble_api_and_google_jobs_apply_option_preference(self):
        import os
        from types import SimpleNamespace
        from unittest.mock import patch
        from sources import aggregators

        old_j = os.environ.get("JOOBLE_API_KEY")
        os.environ["JOOBLE_API_KEY"] = "test-jooble-key"
        try:
            with patch("sources.aggregators._post_json", side_effect=[
                SimpleNamespace(json=lambda: {"jobs": [{"title": "<b>Vendeur</b> H/F", "company": "Boutique X", "location": "Nice", "source": "hellowork.com", "link": "https://fr.jooble.org/desc/1", "snippet": "Salaire&nbsp;2 100 € / mois", "type": "CDI", "updated": "2026-12-13"}]}),
                SimpleNamespace(json=lambda: {"jobs": []}),
            ]):
                res = aggregators.jooble_jobs("local", "Nice")
                self.assertEqual(len(res), 1)
                self.assertEqual(res[0]["title"], "Vendeur H/F")
                self.assertEqual(res[0]["source"], "Jooble (hellowork.com)")
                self.assertIn("2 100", res[0]["rate"])
        finally:
            if old_j is None:
                os.environ.pop("JOOBLE_API_KEY", None)
            else:
                os.environ["JOOBLE_API_KEY"] = old_j

    def test_email_alerts_graceful_skip_without_env(self):
        import os
        import email_alerts

        old_key = os.environ.pop("EMAIL_API_KEY", None)
        old_from = os.environ.pop("EMAIL_FROM", None)
        try:
            self.assertFalse(email_alerts.mailer_configured())
            res = email_alerts.send_new_offers_email("test@example.com", [{"title": "UI Designer", "url": "https://x"}])
            self.assertEqual(
                email_alerts._offer_link("https://work.wizyx.me", {"id": 42, "url": "https://x"}, "UI Designer"),
                "https://work.wizyx.me/offer?id=42",
            )
            self.assertEqual(
                email_alerts._offer_link("https://work.wizyx.me", {"url": "https://x/job/1"}, "UI Designer"),
                "https://work.wizyx.me/offer?url=https%3A%2F%2Fx%2Fjob%2F1",
            )
            self.assertFalse(res["sent"])
        finally:
            if old_key is not None:
                os.environ["EMAIL_API_KEY"] = old_key
            if old_from is not None:
                os.environ["EMAIL_FROM"] = old_from

    def test_btp_subcategories_and_no_false_positives(self):
        cases = [
            {"title": "Dessinateur Projeteur BIM Revit H/F", "summary": ""},
            {"title": "Technicien Frigoriste / Chauffagiste CVC H/F", "summary": ""},
            {"title": "Maçon coffreur / Conducteur de travaux BTP H/F", "summary": ""},
            {"title": "Chargé de marketing digital et communication - Construction H/F", "summary": ""},
            {"title": "Carrossier Peintre Automobile H/F", "summary": ""},
            {"title": "Technicien Bureau d'Études Électronique - Concepteur Pcb H/F", "summary": ""},
        ]
        tags = self._classify(cases)
        self.assertEqual(tags[0], ["btp_etudes"])
        self.assertEqual(tags[1][0], "btp_elec_cvc")
        self.assertEqual(tags[2], ["btp"])
        self.assertNotIn("btp", tags[3])
        self.assertNotIn("btp_etudes", tags[3])
        self.assertEqual(tags[4], ["auto"])
        self.assertEqual(tags[5], ["industrie"])

    def test_animalier_no_eleveur_substring_false_positives(self):
        cases = [
            {"title": "Infirmier Préleveur à Domicile H/F", "summary": ""},
            {"title": "Technicien Préleveur d'Air H/F", "summary": ""},
            {"title": "RELEVEURS DE COMPTEURS (06) (H/F/D)", "summary": ""},
            {"title": "Toiletteur H/F", "summary": ""},
            {"title": "Éleveur canin H/F", "summary": ""},
        ]
        tags = self._classify(cases)
        self.assertNotIn("animalier", tags[0])
        self.assertNotIn("animalier", tags[1])
        self.assertNotIn("animalier", tags[2])
        self.assertEqual(tags[3], ["animalier"])
        self.assertEqual(tags[4], ["animalier"])

    def test_false_positives_radiographie_bizdev_collectivite(self):
        cases = [
            {"title": "Technicien CND - Radiographie Rayons X H/F", "summary": ""},
            {"title": "Business developer junior H/F", "summary": ""},
            {"title": "Pâtissier de Collectivité Itinérant H/F", "summary": ""},
            {"title": "Vendeur en Animalerie H/F", "summary": ""},
        ]
        tags = self._classify(cases)
        self.assertNotIn("da", tags[0])
        self.assertNotIn("dev", tags[1])
        self.assertIn("commercial", tags[1])
        self.assertNotIn("service_public", tags[2])
        self.assertEqual(tags[3][0], "boutique")

    def test_get_offer_address_ignores_noise_numbers(self):
        script = (
            f'import {{ getOfferAddress }} from "{RADAR_TS.as_uri()}";\n'
            'const a1 = getOfferAddress({ title: "Auxiliaire de Vie Nice Nord H/F", location: "Nice", city: "Nice", details_snippet: "Rejoignez nos 20000 clients satisfaits et 35000 euros de budget" });\n'
            'const a2 = getOfferAddress({ title: "Assistant H/F", location: "06000 Nice", city: "Nice", details_snippet: "" });\n'
            'process.stdout.write(JSON.stringify([a1, a2]));\n'
        )
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        a1, a2 = json.loads(res.stdout)
        self.assertNotIn("Clients", a1)
        self.assertNotIn("20000", a1)
        self.assertEqual(a2, "06000 Nice")

    def test_dedupe_merges_jobboard_company_names(self):
        script = (
            f'import {{ deduplicateOffers }} from "{RADAR_TS.as_uri()}";\n'
            'const offers = [\n'
            '  { title: "Chargé de Communication Corporate et Interne Confirmé H/F", company: "Hellowork", location: "Nice", source: "Indeed", url: "https://indeed/1" },\n'
            '  { title: "Chargé de Communication Corporate et Interne Confirmé H/F", company: "Mathez Transports Internationaux", location: "Nice", source: "HelloWork", url: "https://hw/1" },\n'
            '];\n'
            'const deduped = deduplicateOffers(offers);\n'
            'process.stdout.write(JSON.stringify(deduped.map(o => o.company)));\n'
        )
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        self.assertEqual(json.loads(res.stdout), ["Mathez Transports Internationaux"])

    def test_maioun_style_street_extraction(self):
        import company_sync

        self.assertEqual(
            company_sync.extract_street_address("Poste basé au 42 Bd Fictif à Nice"),
            "42 Bd Fictif à Nice",
        )
        self.assertEqual(
            company_sync.extract_street_address("Lieu : 11 avenue Louis Cappatti, 06200 Nice"),
            "11 avenue Louis Cappatti",
        )
        self.assertEqual(company_sync.extract_street_address("Poste en full remote"), "")
        self.assertTrue(company_sync._same_city("Saint-Laurent-du-Var", "saint laurent du var"))
        self.assertTrue(company_sync._one_typo_apart("smolett", "smollett"))

    def test_restauration_vs_hotellerie_split(self):
        cases = [
            {"title": "Serveur / Chef de rang H/F", "summary": ""},
            {"title": "Cuisinier / Commis de cuisine H/F", "summary": ""},
            {"title": "Réceptionniste Hôtel de nuit H/F", "summary": ""},
            {"title": "Femme de chambre / Gouvernante H/F", "summary": ""},
            {"title": "Equipier Magasin N2 - Animalerie - Jardin H/F", "summary": ""},
        ]
        tags = self._classify(cases)
        self.assertEqual(tags[0], ["restauration"])
        self.assertEqual(tags[1], ["boulangerie"])
        self.assertEqual(tags[2], ["hotellerie"])
        self.assertEqual(tags[3], ["hotellerie", "proprete"])
        self.assertNotIn("restauration", tags[4])
        self.assertNotIn("boulangerie", tags[4])

    def test_dedupe_merges_gendered_and_plural_variants(self):
        script = (
            f'import {{ deduplicateOffers }} from "{RADAR_TS.as_uri()}";\n'
            'const offers = [\n'
            '  { title: "Vendeur Menuiseries H/F", company: "Proesa", location: "Nice", source: "Meteojob", url: "https://m/1" },\n'
            '  { title: "Vendeur Menuiserie H/F", company: "Proesa", location: "Nice", source: "HelloWork", url: "https://hw/1" },\n'
            '  { title: "Vendeur / Vendeuse en menuiserie (H/F)", company: "Proesa - 06", location: "Nice", source: "France Travail", url: "https://ft/1" },\n'
            '];\n'
            'const deduped = deduplicateOffers(offers);\n'
            'process.stdout.write(JSON.stringify(deduped.length));\n'
        )
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        self.assertEqual(json.loads(res.stdout), 1)

    def test_smart_search_and_clean_company_name(self):
        script = (
            f'import {{ matchesSmartSearch, cleanCompanyName }} from "{RADAR_TS.as_uri()}";\n'
            'const out = {\n'
            '  capSpaceToCompact: matchesSmartSearch("Vendeur Cap3000 Saint-Laurent", "cap 3000"),\n'
            '  capCompactToSpace: matchesSmartSearch("Vendeur Cap 3000 Saint-Laurent", "cap3000"),\n'
            '  accentHyphen: matchesSmartSearch("Responsable E-Commerce Débutant", "ecommerce debutant"),\n'
            '  exclusion: matchesSmartSearch("Commercial Immobilier Nice", "commercial -immobilier"),\n'
            '  orQuery: matchesSmartSearch("Figma Product Designer", "webflow, figma"),\n'
            '  synonymRh: matchesSmartSearch("Chargé de Ressources Humaines", "rh"),\n'
            '  deptZeroSix: cleanCompanyName("06"),\n'
            '  settingsJunk: cleanCompanyName("settings_gestmax.customerName"),\n'
            '};\n'
            'process.stdout.write(JSON.stringify(out));\n'
        )
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        data = json.loads(res.stdout)
        self.assertTrue(data["capSpaceToCompact"])
        self.assertTrue(data["capCompactToSpace"])
        self.assertTrue(data["accentHyphen"])
        self.assertFalse(data["exclusion"])
        self.assertTrue(data["orQuery"])
        self.assertTrue(data["synonymRh"])
        self.assertEqual(data["deptZeroSix"], "")
        self.assertEqual(data["settingsJunk"], "")

    def test_service_civique_contract_detection(self):
        from sources.http import detect_contract

        self.assertEqual(detect_contract("Volontaire en Service Civique H/F", "", "cdi"), "service_civique")
        script = (
            f'import {{ getContractBadgeInfo }} from "{RADAR_TS.as_uri()}";\n'
            'const a = getContractBadgeInfo({ title: "Mission Service Civique", contract: "service_civique" });\n'
            'const b = getContractBadgeInfo({ title: "Animateur Service Civique H/F", contract: "" });\n'
            'process.stdout.write(JSON.stringify([a.key, b.key]));\n'
        )
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        self.assertEqual(json.loads(res.stdout), ["service_civique", "service_civique"])

    def test_benevolat_contract_detection(self):
        from sources.http import detect_contract

        self.assertEqual(
            detect_contract("Bénévolat - Je réalise un accompagnement social de personnes en précarité", "", "cdi"),
            "benevolat",
        )
        script = (
            f'import {{ getContractBadgeInfo }} from "{RADAR_TS.as_uri()}";\n'
            'const a = getContractBadgeInfo({ title: "Bénévolat - Accompagnement social", contract: "benevolat" });\n'
            'const b = getContractBadgeInfo({ title: "Bénévole accompagnement H/F", contract: "cdi" });\n'
            'process.stdout.write(JSON.stringify([a.key, b.key]));\n'
        )
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        self.assertEqual(json.loads(res.stdout), ["benevolat", "benevolat"])

    def test_duration_min_max_range(self):
        script = (
            f'import {{ getOfferDurationMonths, offerMatchesDuration }} from "{RADAR_TS.as_uri()}";\n'
            'const o = { title: "CDD", details_snippet: "Contrat : CDD Temps plein\\nDurée minimum : 1 mois\\nDurée maximum : 6 mois" };\n'
            'const d = getOfferDurationMonths(o);\n'
            'process.stdout.write(JSON.stringify({ d, m13: offerMatchesDuration(o, "1_3"), m36: offerMatchesDuration(o, "3_6"), m612: offerMatchesDuration(o, "6_12") }));\n'
        )
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        data = json.loads(res.stdout)
        self.assertEqual(data["d"], {"minMonths": 1, "maxMonths": 6})
        self.assertTrue(data["m13"])
        self.assertTrue(data["m36"])
        self.assertTrue(data["m612"])

    def test_french_date_range_is_shared_by_duration_and_label(self):
        script = (
            f'import {{ getOfferDurationMonths, getOfferDurationLabel }} from "{RADAR_TS.as_uri()}";\n'
            'const o = { title: "CDD", details_snippet: "Du 19 NOVEMBRE au 24 DECEMBRE" };\n'
            'process.stdout.write(JSON.stringify({ duration: getOfferDurationMonths(o), label: getOfferDurationLabel(o) }));\n'
        )
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        data = json.loads(res.stdout)
        self.assertAlmostEqual(data["duration"]["minMonths"], 36 / 30)
        self.assertEqual(data["duration"]["minMonths"], data["duration"]["maxMonths"])
        self.assertEqual(data["label"], "Du 19 novembre au 24 décembre (36 j)")

    def test_new_metiers_screen_hw_and_transit(self):
        script = (
            f'import {{ getOfferTags, cleanOfferSummary, offerMatchesTransit }} from "{RADAR_TS.as_uri()}";\n'
            'const t1 = getOfferTags({ title: "Assistant(e) social(e) H/F" }).metierTags.map(m => m.key);\n'
            'const t2 = getOfferTags({ title: "Équipier de nuit H/F" });\n'
            'const t3 = getOfferTags({ title: "Réparateur de portes automatiques H/F" }).metierTags.map(m => m.key);\n'
            'const desk = getOfferTags({ title: "Chargé de clientèle H/F", details_snippet: "Travail sur CRM et Pack Office" });\n'
            'const cleaned = cleanOfferSummary("Poste génial\\nCréez votre compte Hellowork et activez votre alerte\\nCréez une alerte\\nMétier\\nCDI\\nStage de lycée\\nPostuler\\nSuite");\n'
            'const prof = { home_lat: 43.7034, home_lng: 7.2663 };\n'
            'const vagueOk = offerMatchesTransit({ title: "Vendeur", location: "Nice", latitude: 43.75, longitude: 7.15 }, prof, 30);\n'
            'const farBlocked = offerMatchesTransit({ title: "Vendeur", location: "100 Promenade des Anglais, 06200 Nice", latitude: 43.65, longitude: 7.12 }, prof, 30);\n'
            'const nearOk = offerMatchesTransit({ title: "Vendeur", location: "15 Avenue Jean Médecin, 06000 Nice", latitude: 43.703, longitude: 7.267 }, prof, 30);\n'
            'process.stdout.write(JSON.stringify({ t1, t2k: t2.metierTags.map(m => m.key), t2s: t2.screenKey, t3, deskS: desk.screenKey, cleaned, vagueOk, farBlocked, nearOk }));\n'
        )
        res = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        data = json.loads(res.stdout)
        self.assertIn("travail_social", data["t1"])
        self.assertIn("hotellerie", data["t2k"])
        self.assertEqual(data["t2s"], "noscreen")
        self.assertIn("industrie", data["t3"])
        self.assertEqual(data["deskS"], "screen")
        self.assertNotIn("Créez votre compte Hellowork", data["cleaned"])
        self.assertIn("Poste génial", data["cleaned"])
        self.assertTrue(data["vagueOk"])
        self.assertFalse(data["farBlocked"])
        self.assertTrue(data["nearOk"])

    def test_mjpm_diploma_required(self):
        script = (
            f'import {{ getOfferTags }} from "{RADAR_TS.as_uri()}";\n'
            'const res = getOfferTags({ title: "Mandataire judiciaire à la protection des majeurs H/F" });\n'
            'process.stdout.write(JSON.stringify({ diplomaKey: res.diplomaKey, educationLevel: res.educationLevel, requiredDiplomas: res.requiredDiplomas }));\n'
        )
        out = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        data = json.loads(out.stdout)
        self.assertEqual(data["diplomaKey"], "required")
        self.assertGreaterEqual(data["educationLevel"], 4)
        self.assertIn("diplome juridique reglemente", data["requiredDiplomas"])

    def test_avatar_domain_salary_hours_and_boulangerie_city(self):
        from sources.regional_boards import _boulangerie_loc_matches_city

        self.assertFalse(_boulangerie_loc_matches_city("Ille-Et-Vilaine", "Nice"))
        self.assertTrue(_boulangerie_loc_matches_city("06000 Nice", "Nice"))
        script = (
            f'import {{ getEntityDomain, getOfferCompensation, getOfferWeeklyHours }} from "{RADAR_TS.as_uri()}";\n'
            'const dom = getEntityDomain({ company: "SAS CARAMEL Boulangerie Lou" });\n'
            'const domB = getEntityDomain({ company: "Boulanger Nice" });\n'
            'const comp = getOfferCompensation({ title: "Boulanger", details_snippet: "Salaire : 2 300 € brut / mois" });\n'
            'const hrs = getOfferWeeklyHours({ title: "Vendeur", details_snippet: "Base 39 heures hebdo" });\n'
            'process.stdout.write(JSON.stringify({ dom, domB, monthly: comp?.monthly, hrs }));\n'
        )
        out = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        data = json.loads(out.stdout)
        self.assertEqual(data["dom"], "")
        self.assertEqual(data["domB"], "boulanger.com")
        self.assertEqual(data["monthly"], 2300)
        self.assertEqual(data["hrs"], 39)

    def test_weekend_and_holiday_work_detection(self):
        script = (
            f'import {{ getOfferTags, offerDedupeKey, deduplicateOffers, getOfferMinExperienceYears, getOfferStartDate, offerMatchesStartDate }} from "{RADAR_TS.as_uri()}";\n'
            'const w1 = getOfferTags({ title: "Vendeur", details_snippet: "Travail le week-end et jours fériés" }).isWeekendOrHoliday;\n'
            'const w2 = getOfferTags({ title: "Assistant", details_snippet: "Repos hebdomadaire samedi et dimanche, pas de travail le week-end" }).isWeekendOrHoliday;\n'
            'const w3 = getOfferTags({ title: "Réceptionniste", details_snippet: "Ouvert 7j/7, dimanches et jours fériés par roulement" }).isWeekendOrHoliday;\n'
            'const k1 = offerDedupeKey({ title: "Réceptionniste H/F", company: "Accor", location: "Nice" });\n'
            'const k2 = offerDedupeKey({ title: "Réceptionniste H/F", company: "AccorHotel", location: "Nice" });\n'
            'const expGt10 = getOfferMinExperienceYears({ title: "Directeur", experience_req: "> 10 ans" });\n'
            'const sd1 = getOfferStartDate({ title: "Responsable", details_snippet: "Prise de poste prévue le 1er février 2027" });\n'
            'const sd2 = getOfferStartDate({ title: "Agent", details_snippet: "prise de poste au plus tôt à 3H45" });\n'
            'const sdMatchFuture = offerMatchesStartDate({ title: "Responsable", details_snippet: "Prise de poste prévue le 1er février 2027" }, "2027-01-01");\n'
            'const sdMatchAsap = offerMatchesStartDate({ title: "Vendeur", details_snippet: "Prise de poste : Dès que possible" }, "2027-01-01");\n'
            'const sStd = getOfferTags({ title: "Standardiste H/F" }).screenKey;\n'
            'const sRec = getOfferTags({ title: "Réceptionniste H/F", details_snippet: "Accueil physique et gestion du standard téléphonique" }).screenKey;\n'
            'const sHost = getOfferTags({ title: "Hôte d\'accueil / Standardiste H/F" }).screenKey;\n'
            'const dir1 = getOfferTags({ title: "Directeur de magasin H/F" }).metierTags.map(m => m.key);\n'
            'const dir2 = getOfferTags({ title: "Assistant de direction H/F" }).metierTags.map(m => m.key);\n'
            'const u1 = offerDedupeKey({ title: "Employé de mise en rayon fruits et légumes H/F", company: "Coopérative U", location: "Nice" });\n'
            'const u2 = offerDedupeKey({ title: "Employé de mise en rayon fruits et légumes H/F", company: "U Commercants", location: "Nice" });\n'
            'const dedPrefix = deduplicateOffers([\n'
            '  { url: "https://a/1", title: "Vendeur H/F", company: "Carrefour", location: "Nice" },\n'
            '  { url: "https://b/2", title: "Vendeur H/F", company: "CarrefourMarket", location: "Nice" },\n'
            ']).length;\n'
            'const dedDistinct = deduplicateOffers([\n'
            '  { url: "https://a/1", title: "Vendeur H/F", company: "Zara", location: "Nice", summary: "Conseil client pret a porter mode femme collection" },\n'
            '  { url: "https://b/2", title: "Vendeur H/F", company: "Fnac", location: "Nice", summary: "Vente produits culturels livres informatique audio televiseurs" },\n'
            ']).length;\n'
            'process.stdout.write(JSON.stringify({ w1, w2, w3, k1, k2, expGt10, sd1, sd2, sdMatchFuture, sdMatchAsap, sStd, sRec, sHost, dir1, dir2, u1, u2, dedPrefix, dedDistinct }));\n'
        )
        out = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        data = json.loads(out.stdout)
        self.assertTrue(data["w1"])
        self.assertFalse(data["w2"])
        self.assertTrue(data["w3"])
        self.assertEqual(data["k1"], data["k2"])
        self.assertGreater(data["expGt10"], 10)
        self.assertEqual(data["sd1"], "1er février 2027")
        self.assertIsNone(data["sd2"])
        self.assertTrue(data["sdMatchFuture"])
        self.assertFalse(data["sdMatchAsap"])
        self.assertEqual(data["sStd"], "screen")
        self.assertEqual(data["sRec"], "noscreen")
        self.assertEqual(data["sHost"], "noscreen")
        self.assertIn("direction", data["dir1"])
        self.assertIn("boutique", data["dir1"])
        self.assertNotIn("direction", data["dir2"])
        self.assertEqual(data["u1"], data["u2"])
        self.assertEqual(data["dedPrefix"], 1)
        self.assertEqual(data["dedDistinct"], 2)

    def test_deduplicate_offers_in_db(self):
        import sqlite3
        from web import _deduplicate_offers_in_db

        conn = sqlite3.connect(":memory:")
        conn.execute(
            """
            CREATE TABLE offers (
                id INTEGER PRIMARY KEY,
                title TEXT, company TEXT, location TEXT, city TEXT,
                rate TEXT, score INTEGER, summary TEXT, details_snippet TEXT,
                status TEXT, notes TEXT, education TEXT, certifications TEXT,
                experience_req TEXT, skills_req TEXT, first_seen_at TEXT
            )
            """
        )
        conn.executemany(
            "INSERT INTO offers VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [
                (1, "Employé de mise en rayon H/F", "Coopérative U", "Nice", "Nice", "", 70, "Mise en rayon", "", "nouveau", "", "", "", "", "", "2026-12-01"),
                (2, "Employé de mise en rayon H/F", "U Commercants", "Nice", "Nice", "1800 € / mois", 75, "Mise en rayon fruits", "Longue description", "nouveau", "", "", "", "", "", "2026-12-02"),
                (3, "Réceptionniste H/F", "Accor", "Nice", "Nice", "", 80, "Accueil clients", "", "sauvegardé", "", "", "", "", "", "2026-12-01"),
                (4, "Réceptionniste H/F", "AccorHotel", "Nice", "Nice", "2100 € / mois", 65, "Accueil clients hôtel", "", "nouveau", "", "", "", "", "", "2026-12-02"),
            ],
        )
        removed = _deduplicate_offers_in_db(conn)
        self.assertEqual(removed, 2)
        rows = conn.execute("SELECT id, company, rate, status FROM offers ORDER BY id").fetchall()
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0][0], 2)
        self.assertEqual(rows[1][0], 3)
        self.assertEqual(rows[1][2], "2100 € / mois")
        self.assertEqual(rows[1][3], "sauvegardé")
        conn.close()

    def test_dedupe_keeps_distinct_contracts_cdi_vs_cdd(self):
        import sqlite3
        from web import _deduplicate_offers_in_db
        from missions import to_offers

        conn = sqlite3.connect(":memory:")
        conn.execute(
            """
            CREATE TABLE offers (
                id INTEGER PRIMARY KEY,
                title TEXT, company TEXT, location TEXT, city TEXT,
                rate TEXT, score INTEGER, summary TEXT, details_snippet TEXT,
                status TEXT, notes TEXT, education TEXT, certifications TEXT,
                experience_req TEXT, skills_req TEXT, first_seen_at TEXT, contract TEXT
            )
            """
        )
        conn.executemany(
            "INSERT INTO offers VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [
                (1, "CDI - Conseiller de vente - Nice H/F/X", "Chanel", "Nice", "Nice", "", 70, "Vente", "", "nouveau", "", "", "", "", "", "2026-12-01", "cdi"),
                (2, "CDD - Conseiller de vente - Nice H/F/X", "Chanel", "Nice", "Nice", "", 70, "Vente", "", "nouveau", "", "", "", "", "", "2026-12-01", "cdd"),
                (3, "CDI - Responsable de ventes - Nice H/F", "Chanel", "Nice", "Nice", "", 80, "Mgmt", "", "nouveau", "", "", "", "", "", "2026-12-01", "cdi"),
                (4, "Responsable de ventes - Nice", "Chanel", "Nice", "Nice", "3000 €", 75, "Mgmt", "Desc", "nouveau", "", "", "", "", "", "2026-12-02", ""),
            ],
        )
        removed = _deduplicate_offers_in_db(conn)
        self.assertEqual(removed, 1)
        titles = [r[0] for r in conn.execute("SELECT title FROM offers ORDER BY id").fetchall()]
        self.assertEqual(len(titles), 3)
        conn.close()

        from sources.http import _mission
        scored = [
            (_mission("CDI - Conseiller de vente - Nice H/F/X", "https://chanel/1", "Workday", company="Chanel", location="Nice", contract="cdi"), 80, "CDI"),
            (_mission("CDD - Conseiller de vente - Nice H/F/X", "https://chanel/2", "Workday", company="Chanel", location="Nice", contract="cdd"), 79, "CDD"),
        ]
        offers = to_offers(scored, "local", "Nice")
        self.assertEqual(len(offers), 2)

    def test_aide_a_la_personne_diploma_flags(self):
        script = (
            f'import {{ getOfferTags }} from "{RADAR_TS.as_uri()}";\n'
            'const ap = getOfferTags({ title: "Auxiliaire de Puériculture H/F", details_snippet: "Crèche Babilou Nice" });\n'
            'const asg = getOfferTags({ title: "Aide-Soignant(e) SSIAD H/F", details_snippet: "Soins à domicile" });\n'
            'const adv = getOfferTags({ title: "Auxiliaire de vie H/F", details_snippet: "DEAES ou ADVF exigé" });\n'
            'const noDip = getOfferTags({ title: "Aide à domicile H/F", details_snippet: "Poste ouvert sans diplôme, débutant accepté" });\n'
            'console.log(JSON.stringify({\n'
            '  ap: ap.diplomaKey, asg: asg.diplomaKey, adv: adv.diplomaKey, noDip: noDip.diplomaKey,\n'
            '  advReq: adv.requiredDiplomas\n'
            '}));\n'
        )
        res = subprocess.run(
            ["node", "--experimental-strip-types", "--input-type=module", "-e", script],
            capture_output=True, text=True, check=True,
        )
        data = json.loads(res.stdout.strip())
        self.assertEqual(data["ap"], "required")
        self.assertEqual(data["asg"], "required")
        self.assertEqual(data["adv"], "required")
        self.assertNotEqual(data["noDip"], "required")
        self.assertTrue(any("deaes" in d or "advf" in d for d in data["advReq"]))

    def test_granular_contract_duration_filter(self):
        script = (
            f'import {{ offerMatchesDuration }} from "{RADAR_TS.as_uri()}";\n'
            'const o5d = { title: "Mission 5 jours", details_snippet: "Durée de 5 jours" };\n'
            'const o2w = { title: "CDD 2 semaines", details_snippet: "Contrat de 2 semaines" };\n'
            'const o2m = { title: "Stage 2 mois", details_snippet: "Durée : 2 mois" };\n'
            'const o6m = { title: "CDD 6 mois", details_snippet: "Durée : 6 mois" };\n'
            'const o12m = { title: "Alternance 12 mois", details_snippet: "Contrat 12 mois" };\n'
            'const o24m = { title: "Alternance 2 ans", details_snippet: "2 ans d\'alternance" };\n'
            'console.log(JSON.stringify({\n'
            '  lt1w: offerMatchesDuration(o5d, "lt1w"),\n'
            '  w1_4: offerMatchesDuration(o2w, "1_4w"),\n'
            '  m2: offerMatchesDuration(o2m, "2m"),\n'
            '  m6: offerMatchesDuration(o6m, "6m"),\n'
            '  m12: offerMatchesDuration(o12m, "12m"),\n'
            '  m24: offerMatchesDuration(o24m, "24m"),\n'
            '  m6_reject_2m: offerMatchesDuration(o2m, "6m"),\n'
            '}));\n'
        )
        res = subprocess.run(
            ["node", "--experimental-strip-types", "--input-type=module", "-e", script],
            capture_output=True, text=True, check=True,
        )
        data = json.loads(res.stdout.strip())
        for k in ("lt1w", "w1_4", "m2", "m6", "m12", "m24"):
            self.assertTrue(data[k], msg=k)
        self.assertFalse(data["m6_reject_2m"])

    def test_profile_experience_penalty_and_5y_detection(self):
        script = (
            f'import {{ applyProfileExclusions, deduplicateOffers, getOfferMinExperienceYears, getOfferTags }} from "{RADAR_TS.as_uri()}";\n'
            'const offer5y = { url: "https://hw/1", title: "Chargé du Suivi", score: 80, details_snippet: "Expérience 5 ans minimum exigée" };\n'
            'const minY = getOfferMinExperienceYears(offer5y);\n'
            'const [penalized] = applyProfileExclusions([offer5y], { experience_years: 1 });\n'
            'const dutchReq = { url: "https://hw/2", title: "Conseiller", score: 80, details_snippet: "Néerlandais obligatoire" };\n'
            'const dutchOpt = { url: "https://hw/3", title: "Vendeur", score: 80, details_snippet: "La maîtrise du néerlandais serait un plus" };\n'
            'const resLang = applyProfileExclusions([dutchReq, dutchOpt], { languages: ["Français"] });\n'
            'const armMah = deduplicateOffers([\n'
            '  { url: "https://arm/1", title: "ACCUEIL CENTRE COMMERCIAL @ NISSA LA BELLA ! - WEEK-END, samedi et dimanche", company: "Armonia", location: "06000 Nice" },\n'
            '  { url: "https://hw/4", title: "Accueil Centre Commercial Nissa la Bella - Week-End Samedi et Dimanche H/F", company: "MAHOLA", location: "Nice - 06" },\n'
            ']).length;\n'
            'const accTags = getOfferTags({ title: "ACCUEIL CENTRE COMMERCIAL @ NISSA LA BELLA !", company: "Armonia" }).metierTags.map(m => m.key);\n'
            'const decTags = getOfferTags({ title: "Expert-comptable", details_snippet: "Vous êtes diplômé du DEC" });\n'
            'const saTags = getOfferTags({ title: "Conseiller de ventes sales advisor H/F" }).metierTags.map(m => m.key);\n'
            'const cineTags = getOfferTags({ title: "Agent d\'accueil et billetterie cinéma concert H/F" }).metierTags.map(m => m.key);\n'
            'const majTags = getOfferTags({ title: "Majordome / Butler H/F" }).metierTags.map(m => m.key);\n'
            'const voyTags = getOfferTags({ title: "Conseiller voyages / agent de réservation H/F" }).metierTags.map(m => m.key);\n'
            'const propTags = getOfferTags({ title: "Agent d\'entretien et nettoyage H/F" }).metierTags.map(m => m.key);\n'
            'const sgTags = getOfferTags({ title: "Facility Manager / Services généraux H/F" }).metierTags.map(m => m.key);\n'
            'process.stdout.write(JSON.stringify({ minY, score: penalized.score, resLen: resLang.length, optScore: resLang[0]?.score, armMah, accTags, decDip: decTags.diplomaKey, decLvl: decTags.educationLevel, saTags, cineTags, majTags, voyTags, propTags, sgTags }));\n'
        )
        out = subprocess.run(
            ["node", "--input-type=module", "--experimental-strip-types", "-e", script],
            capture_output=True, text=True, encoding="utf-8", timeout=15, check=True,
        )
        data = json.loads(out.stdout)
        self.assertEqual(data["minY"], 5)
        self.assertEqual(data["score"], 45)
        self.assertEqual(data["resLen"], 1)
        self.assertEqual(data["optScore"], 65)
        self.assertEqual(data["armMah"], 1)
        self.assertNotIn("commercial", data["accTags"])
        self.assertIn("accueil_billetterie", data["accTags"])
        self.assertEqual(data["decDip"], "required")
        self.assertEqual(data["decLvl"], 5)
        self.assertIn("boutique", data["saTags"])
        self.assertNotIn("commercial", data["saTags"])
        self.assertIn("accueil_billetterie", data["cineTags"])
        self.assertIn("event", data["cineTags"])
        self.assertIn("hotellerie", data["majTags"])
        self.assertIn("tourisme_voyage", data["voyTags"])
        self.assertIn("proprete", data["propTags"])
        self.assertNotIn("services", data["propTags"])
        self.assertIn("services", data["sgTags"])

    def test_wttj_mission_salary_geo_and_sections(self):
        from sources.wttj import _wttj_mission

        hit = {
            "name": "Product Designer",
            "slug": "product-designer",
            "organization": {"name": "Acme", "slug": "acme"},
            "offices": [{"address": "10 Rue Masséna", "zip_code": "06000", "city": "Nice"}],
            "_geoloc": {"lat": 43.698, "lng": 7.269},
            "contract_type": "full_time",
            "salary_minimum": None,
            "salary_maximum": 70000,
            "salary_period": "yearly",
            "summary": "Résumé du poste.",
            "key_missions": ["Concevoir l'interface"],
            "profile": "3 ans d'expérience",
            "benefits": [{"name": "Mutuelle"}],
        }
        m = _wttj_mission(hit, "cdi")
        self.assertEqual(m["rate"], "70 k€/an")
        self.assertEqual(m["latitude"], 43.698)
        self.assertIn("10 Rue Masséna", m["location"])
        self.assertIn("Vos missions :\n• Concevoir l'interface", m["details_snippet"])
        self.assertIn("Avantages :\nMutuelle", m["details_snippet"])


if __name__ == "__main__":
    unittest.main()
