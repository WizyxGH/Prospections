export interface JobSubcategory {
  key: string;
  label: string;
  test: (t: string) => boolean;
}

export interface JobCategory {
  category: string;
  categoryLabel: string;
  subs: JobSubcategory[];
}

export const JOB_TAXONOMY: JobCategory[] = [
  {
    category: "design",
    categoryLabel: "Design, Graphisme & Audiovisuel",
    subs: [
      { key: "uiux", label: "UI/UX & Product Design", test: (t: string) => /ui[\/\s]?ux|ux[\/\s]?ui|\bux\b|\bui\b|product design|service.*designer|business designer|designer produit|design system|figma|wireframe|ergonom|maquett/i.test(t) },
      { key: "da", label: "Direction Artistique & Graphisme", test: (t: string) => /direction artistique|directeur artistique|directrice artistique|\bda\b|\bgraphi|brand design|identit[eé] visuelle|\b3d\b|infograph|illustrat|webdesign|(?<!\brtl\s+)\bdesigner\b(?!\s*(?:rtl|hardware|asic))/i.test(t) },
      { key: "video", label: "Vidéo, Montage & Motion", test: (t: string) => /monteur\s*(?:vid[eé]o|audiovisuel|cin[eé]ma|trucage)|monteur-?cadreur|montage vid[eé]o|motion design|audiovisuel|cadreur|vid[eé]aste|after effects|premiere pro|photographe|technicien(?:ne)?\s+(?:du\s+)?son\s+(?:et\s+)?vid[eé]o/i.test(t) },
    ],
  },
  {
    category: "product",
    categoryLabel: "Produit & Gestion de projet",
    subs: [
      { key: "pm", label: "Product Manager / Owner & Chef de projet", test: (t: string) => /product manager|product owner|chef de produit|\bpo\b|\bpmo\b|project management officer|chef(?:\s*-\s*cheffe|\(fe\)|\.?fe|e)?\s+(?:de\s+)?projets?|directeur(?:\(rice\)|rice)?\s+de\s+projets?|scrum master|agile|coordinateur(?:\(trice\)|trice)?\s+(?:de\s+)?(?:programme|centre)|project manager|\bmoa\b|\bmoe\b|\bamo\b|ma[iî]trise d['’]ouvrage|charg[eé](?:\(e\)|\/e|e)?\s+(?:de\s+)?(?:mission|projet|coordination|planification)|operations? coordinator|planificateur|demand planner/i.test(t) },
    ],
  },
  {
    category: "marketing",
    categoryLabel: "Marketing & Communication",
    subs: [
      { key: "social", label: "Social Media & Influence", test: (t: string) => /social m[eé]dia|community manag|influenceu(?:r|se)|marketing d['’]influence|tiktok|instagram|r[eé]seaux sociaux|\bugc\b|content creator|cr[eé]at(eur|rice) de contenu/i.test(t) },
      { key: "comm", label: "Marketing, Communication & SEO", test: (t: string) => !/t[eé]l[eé]com|fibre optique|\bftth\b|r[eé]seaux?\s+(?:de\s+|et\s+)?communication|syst[eè]mes?\s+de\s+communication|promotion\s+immobili[eè]re/i.test(t) && /marketing|charg[eé](?:\(e\)|e)? de comm|\bcommunication\b|relations presse|attach[eé](?:\(e\)|e)? de presse|media relations|brand manager|digital manager|\bseo\b|\bsea\b|trafic manager|\bcrm\b/i.test(t) },
      { key: "copy", label: "Copywriting & Rédaction", test: (t: string) => /copywrit|ux writ|r[eé]dact|concepteur.r[eé]dacteur|storytelling|content manager|content design|journaliste|[eé]ditorial/i.test(t) },
      { key: "ecom", label: "E-Commerce & Acquisition", test: (t: string) => !/pr[eé]parat(?:eur|rice)\s+de\s+commandes?|cariste|magasinier|manutention|entrep[oô]t/i.test(t) && /shopify|e-commerce|ecommerce|\bconversion\b|\bcro\b|\bgrowth\b|(?<!talent\s+)acquisition|meta ads|google ads|marketplace|merchandising/i.test(t) },
    ],
  },
  {
    category: "tech",
    categoryLabel: "Tech, IT & Data",
    subs: [
      { key: "nocode", label: "No-Code & Automatisation", test: (t: string) => /no-?code|\bwebflow\b|\bframer\b|\bbubble\.io\b|\bmake\.com\b|\bzapier\b|\bairtable\b|\bn8n\b/i.test(t) },
      { key: "dev", label: "Développement & Ingénierie Logicielle", test: (t: string) => /d[eé]veloppe(?:ur|use)(?!\s+(?:de\s+)?(?:territoire|territorial|commercial|foncier|r[eé]seau|franchise|[eé]conomique|d['’]affaires|client[eè]le|rural|touristique|partenariat))|(?<!business\s+)\bdeveloper\b|software.*engineer|ing[eé]nieur\s+(?:d[eé]veloppement|logiciel|web|cloud|devops|fullstack|front|back)|d[eé]veloppement logiciel|int[eé]grateur.*logiciel|solutions? logicielles?|logiciels? embarqu[eé]s?|embedded software|responsable application back|architecte?\s+(?:logiciel|applicatif|technique|cloud|solutions?|web|mobile|front|back|fullstack)|front-?end|back-?end|fullstack|tech lead|\bangular\b|\bvba\b|\breact(?:\.?js)?\b|\bvue(?:\.?js)?\b|\bnode(?:\.?js)?\b|\bpython\b|\bjavascript\b|\btypescript\b|\bflutter\b|\bios\b|\bandroid\b|\bjava\b|c\+\+|\bphp\b|\.net\b|\bdevops\b|\bdevsecops\b|\bkubernetes\b|\bcloud\b|\bfpga\b|(?:syst[eè]mes?|informatique|[eé]lectronique)\s+embarqu[eé]s?|testeur logiciel|\btlo\b/i.test(t) },
      { key: "it_support", label: "IT, Systèmes, Réseaux & Cybersécurité", test: (t: string) => /administrateur (?:syst[eè]me|moodle|plm|oracle|bdd|base de donn[eé]es|linux|windows|cloud|r[eé]seau)|architecte?\s+(?:r[eé]seau|syst[eè]mes?|s[eé]curit[eé]|cybers[eé]curit[eé]|infra(?:structure)?|\bsi\b|\bit\b)|syst[eè]mes? et r[eé]seaux|syst[eè]mes? d['’]information|infrastructure informatique|middleware|\bplm\b|\bsi\b|\bsic\b|(?:ing[eé]nieur|administrateur|technicien)\s+(?:r[eé]seau|syst[eè]mes?)|\bsysops?\b|technicien informatique|correspondant informatique|consultant(?:e)?\s+(?:fonctionnel|informatique)|analyste (?:fonctionnel|d['’]exploitation)|qa fonctionnel|support fonctionnel|mainframe|support (?:it|informatique|applicatif|utilisateurs?|de proximit[eé])|aux utilisateurs en informatique|int[eé]grateur siem|consultant grc|helpdesk|cybers[eé]curit[eé]|cybersecurity|\brssi\b|\bcsirt\b|(?<![a-z0-9.])\bsoc\b(?![.])|t[eé]l[eé]com|\bftth\b|gsm\s*-\s*radio|\berp\b|\bsap\b|dsi\b|responsable d['’]application|\btma\b|manager it\b|integration consulting|lead security\b|administrateur e3d|consultant\s+test/i.test(t) },
      { key: "data", label: "Data, IA & BI", test: (t: string) => /data analyst|data scientist|data engineer|data domain manager|architecte?\s+(?:data|ia|donn[eé]es|bi)|business analyst|product definition analyst|business intelligence|\bbi\b|machine learning|deep learning|computer vision|intelligence artificielle|\bia\b|\bllm\b|inference\s+engineer|power bi|tableau/i.test(t) },
    ],
  },
  {
    category: "vente",
    categoryLabel: "Commerce & Vente",
    subs: [
      { key: "boutique", label: "Vente en boutique, Magasin & Luxe", test: (t: string) => /conseil(?:l|li)(?:er|ère|er\(ère\))\s+(?:(?:de|en|de\s*\/\s*en|technique\s+de)\s+)?(?:ventes?|mode)|conseill(?:er|ère)\s+(?:services?\s+et\s+)?exp[eé]riences?\s+client|collaborateur\s+charg[eé]\s+des\s+ventes|sales\s+(?:advisor|associate|assistant)|client\s+advisor|conseiller\s+free|vendeu(r|se)|fleuriste|art\s+floral|boutique|showroom|magasin|point de vente|department manager|store (?:operations )?manager|directeur(?:\.?trice)?\s+(?:de\s+)?magasin|responsable\s+(?:de\s+)?magasin|agent de comptoir|pop-up|pr[eê]t[- ]?[aà][- ]?porter|animateur\s+commercial|animatrice\s+commerciale|d[eé]monstrat(?:eur|rice)|promoteur\s+des\s+ventes|retail artist|employ[eé](?:\s+polyvalent)?\s+(?:de\s+|en\s+)?(?:boulangerie|p[aâ]tisserie)/i.test(t) },
      { key: "commercial", label: "Commercial B2B, Account & Terrain", test: (t: string) => /(?<!employ[eé](?:\(e\)|e)?\s+|centre\s+|galerie\s+)commercial(?!e?\s*(?:centre|galerie))|\bsales\b(?!\s+(?:advisor|associate|assistant))|business develop|business engineer|d[eé]l[eé]gu[eé](?:e|es)?\s+(?:m[eé]dical|pharmaceutique|commercial)|d[eé]veloppe(?:ur|use)\s+(?:de\s+)?(?:territoire|territorial|foncier|r[eé]seau|franchise|[eé]conomique|d['’]affaires)|business manager|account manager|account executive|customer success|partenariat|territory manager|chef de secteur|comptes? cl[eé]s?|directeur de comptes?|apporteur d['’]affaires|responsable de secteur(?!\s*(?:d['’]aide|aide\s+[aà]\s+domicile|social|m[eé]dico|petite\s+enfance|propret[eé]|nettoyage))|responsable de r[eé]gion|directeur r[eé]gional|responsable r[eé]gional|n[eé]gociat(eur|rice)|\bvrp\b|prospection|prospecteur|charg[eé](?:\(e\)|e)?\s*(?:de\s+)?client[eè]le|conseiller\s+(?:de\s+)?client(?:[eè]le)?|(?:charg[eé]|responsable)(?:\(e\)|e)? d['’]affaires|ing[eé]nieur d['’]affaires|chef des ventes|(?:directeur|responsable)\s+(?:des\s+)?ventes?|force de vente|conqu[eê]te\s*&\s*fid[eé]lisation|(?:responsable|charg[eé]|gestionnaire)\s+(?:de\s+)?portefeuille(?!\s*(?:comptable|paie|social|.*expertise\s+comptable))|(?:responsable|directeur(?:\(trice\)|\.?trice)?)\s+(?:d['’]\s*)?agence|charg[eé] de d[eé]veloppement|recruteur\s+de\s+donateurs|collecteur\s+de\s+dons|ambassadeur\s+de\s+marque|cession de fonds de commerce/i.test(t) },
      { key: "relation_client", label: "Relation Client, Téléconseil & SAV", test: (t: string) => /relation(?:s)? (?:client(?:s)?|partenaires|investisseurs|entreprises)|service(?:s)? client(?:s)?|accueil client|t[eé]l[eé]conseill|\bsav\b|\badv\b|charg[eé](?:\(e\)|e)? d['’]enqu[eê]te|enqu[eê]teur(?:\s+terrain)?|standardiste|op[eé]rat(?:eur|rice)\s+t[eé]l[eé]phonique|conseiller\s+(?:client[eè]le|sav|service\s+client)|support\s+client|client\s+support|gestion\s+client|commandes?\s+clients?/i.test(t) },
      { key: "distribution", label: "Caisse & Grande Distribution", test: (t: string) => /h[oô]te(?:sse)?\s*(?:d['’]accueil|de\s*caisse|services clients)|caissi(?:er|[eè]re)|employ[eé](?:\(e\)|e)?\s*(?:commercial|de\s+libre[- ]service|libre[- ]service|r[oô]tisserie|fruits|polyvalent\s+(?:de|en)\s+commerce|(?:de|en)\s+commerce)|supermarch[eé]|manager commerce|manageur bazar|responsable de d[eé]partement|responsable literie|[eé]picerie|primeurs?|fruits et l[eé]gumes|pr[eé]parateur fra[iî]che|merchandis(?:er|eur)|marchandiseur|inventoriste|rayon|eldph|caisse|mise en rayon|grande distribution|\blibre[- ]services?\b|drive|\bfiliale\b|papeterie/i.test(t) },
    ],
  },
  {
    category: "bouche",
    categoryLabel: "Restauration, Hôtellerie & Métiers de bouche",
    subs: [
      { key: "boulangerie", label: "Cuisine, Fourneaux & Métiers de bouche", test: (t: string) => (!/\b(?:vendeur|vendeuse|conseiller|conseill[eè]re|livreur|livreuse|logisticien|logisticienne|employ[eé]\s+de\s+rayon|mise\s+en\s+rayon|caissi(?:er|[eè]re)|h[oô]te(?:sse)?)\b|(?:responsable|manager|chef|adjoint)\s+de\s+rayon|employ[eé](?:\s+polyvalent)?\s+(?:de\s+|en\s+)?(?:boulangerie|p[aâ]tisserie)/i.test(t) && /boulang[eè]r(?:e|ie)?|p[aâ]tissi(?:er|ère|erie)|touri(?:er|ère)|viennoisi(?:er|ère)|chocolati(?:er|ère|erie)|glaci(?:er|ère)|mitron|aide[- ]boulanger|commis\s+(?:de\s+)?(?:p[aâ]tisserie|boulangerie)|bouch(?:er|ère|erie)|charcuti(?:er|ère|erie)|traiteur|fromag(?:er|ère|erie)|poissonn?i(?:er|ère|erie)|tonnelier|d[eé]sosseur|pareur|agent de cri[eé]e/i.test(t)) || (!/(?:concepteur|vendeur|poseur|monteur|cuisiniste).*cuisine/i.test(t) && /cuisini(?:er|ère)|\bcuisto\b|cuisine(?:r|rie)?\s+(?:centrale|collective|traditionnelle|gastronomique)|chef\s+(?:de\s+cuisine|cuisinier|de\s+partie|g[eé]rant|tournant)|demi[- ]chef\s+de\s+partie|second\s+de\s+cuisine|sous[- ]?chef|\bcommis\b(?!\s+(?:de\s+)?(?:salle|bar|mini[- ]?bar|restaurant|bureau|office|greffe))|aide\s+(?:de\s+|en\s+)?cuisine|agent\s+de\s+cuisine|head\s+chef|employ[eé]\s+polyvalent\s+de\s+cuisine|[eé]quipier\s+de\s+cuisine|pr[eé]parat(?:eur|rice)\s+(?:culinaire|(?:de\s+)?plats?\s+cuisin[eé]s?)|plats?\s+cuisin[eé]s?|pr[eé]parations?\s+(?:froides|chaudes)|sushi(?:man|woman)|ma[iî]tre\s+sushi|pr[eé]parat(?:eur|rice)\s+(?:de\s+)?sushi|chef\s+sushi|pizza[iï]olo|cr[eê]pier|r[oô]tisseur|grillardin|saucier|entrem[eé]tier|garde[- ]manger|[eé]caill(?:er|ère)|glacier|plongeur|responsable\s+de\s+plonge|agent\s+de\s+restauration\s+collective|chef\s+g[eé]rant/i.test(t)) },
      { key: "restauration", label: "Salle, Bar & Service", test: (t: string) => !/(?:concepteur|vendeur|poseur|monteur|cuisiniste).*cuisine/i.test(t) && (!/\b(?:cuisini(?:er|ère)|\bcuisto\b|chef\s+(?:de\s+cuisine|cuisinier|de\s+partie|g[eé]rant)|second\s+de\s+cuisine|sous[- ]?chef|plongeur|pizza[iï]olo|cr[eê]pier|r[oô]tisseur|grillardin|saucier|entrem[eé]tier|garde[- ]manger)\b|(?<![a-zàâäéèêëïîôöùûüç])[eé]caill(?:er|ère)\b/i.test(t) || /\b(?:serveu(?:r|se)|barman|barmaid|bartender|barista|chef\s+de\s+rang|ma[iî]tre\s+d['’]h[oô]tel|responsable\s+de\s+salle|directeur\s+de\s+salle|sommelier|runner)\b/i.test(t)) && /restauration|restaurant|cantine|caf[eé]t[eéa]ria|buvetier|\brunner\b|serveu(r|se)|barman|barmaid|bartender|mixologue|barista|\bbar\b|commis\s+(?:de\s+)?(?:salle|bar|mini[- ]?bar|restaurant)|chef de rang|demi[- ]chef de rang|ma[iî]tre d['’]h[oô]tel|responsable (?:de salle|f&b)|directeur de salle|food\s*&\s*beverage|sommelier|limonadier|gar[cç]on de caf[eé]|snacking|[eé]quipier\s+(?:polyvalent|de\s+restauration|polyvalent\s+.*restauration|fast[- ]food)|employ[eé]\s+(?:polyvalent\s+)?(?:de\s+|en\s+)?(?:restauration|caf[eé]t[eéa]ria|cantine)|\bkfc\b|burger king|mcdonald/i.test(t) },
      { key: "hotellerie", label: "Hôtellerie & Hébergement", test: (t: string) => !/\b(?:technicien(?:ne)?|agent|ouvrier(?:e)?|responsable)\s+(?:polyvalent\s+)?(?:de\s+)?maintenance\b/i.test(t) && (/\bh[oô]tel(?:lerie|ier|i[eè]re)?\b|r[eé]ceptionniste|(?:chef(?:\(fe\)|e)?|responsable|premier|chef de brigade)\s+(?:de\s+)?r[eé]ception|night\s*audit|gour?vernante?|femme de chambre|valet de chambre|majordome|\bbutler\b|voiturier|portier|groom|employ[eé]\s+d['’][eé]tage|intendant(?:\s+(?:de\s+propri[eé]t[eé]|priv[eé]))?|[eé]quipier(?:\(ère\)|ère)?\s+(?:de\s+nuit|d['’][eé]tages?)|employ[eé](?:e)?\s+polyvalent(?:e)?\s+de\s+nuit|h[eé]bergement|r[eé]sidence h[oô]teli[eè]re|\bhospitality\b|mama shelter|petits?\s+d[eé]jeuners?/i.test(t)) },
    ],
  },
  {
    category: "aeroport",
    categoryLabel: "Transport, Logistique, Aéroport & Sécurité",
    subs: [
      { key: "aeroport", label: "Aéroport (Escale & Piste)", test: (t: string) => !/\b(?:infirmi(?:er|ère)|m[eé]decin|aide[- ]soignant(?:e)?|ambulanci(?:er|ère))\b/i.test(t) && /a[eé]roport|agent d'escale|agent de piste|bagagiste|aviapartner|alyzia|swissport|handling/i.test(t) },
      { key: "surete", label: "Sûreté & Sécurité privée", test: (t: string) => (/s[uû]ret[eé]/i.test(t) && !/(?:technicien|ing[eé]nieur|maintenance|[eé]lectronique|nucl[eé]aire|fonctionnement)/i.test(t)) || /cqp\s*asa|filtrage|agent(?:\s*\/\s*agente?)?\s+de\s+s[eé]curit[eé]|agent de surveillance|t[eé]l[eé]surveillance|vid[eé]oprotection|vid[eé]osurveillance|rondier|ma[iî]tre[- ]?chien(?!.*parachutiste)|cynophile|garde du corps|chef de poste|s[eé]curit[eé] incendie|s[eé]curit[eé] priv[eé]e?|manager s[eé]curit[eé]|responsable s[eé]curit[eé]|coordinateur s[eé]curit[eé]|agent de pr[eé]vention|protection incendie|\bssiap\b|\bssi\b|vigile|pompier/i.test(t) },
      { key: "transport", label: "Transport & Conduite (Chauffeur, Livreur)", test: (t: string) => /chauffeur|conduct(?:eur|rice)(?!\s+de\s+travaux)|\bpl\b|\bspl\b|livreu(r|se)|transporteur|convoyeur(?:\s+de\s+v[eé]hicules)?|\bconvoyeur\b|\bd[eé]m[eé]nageur\b|d[eé]panneur[- ]?remorqueur|coursier|\bvtc\b|taxi|matelot|exploitant transport|pilotage transport|superviseur transport|coordinateur\s+transport|agent\s+de\s+courrier|facteur|location de v[eé]hicules/i.test(t) },
      { key: "logistique", label: "Logistique, Entrepôt & Supply Chain", test: (t: string) => /cariste|carsite|logistique|logisticien(?:ne)?|magasinier|pr[eé]parat(eur|rice) de commandes?|manutention|emballeur|peseur|plateforme exp[eé]dition|caces|supply chain|affr[eé]teur|entrep[oô]t|agent de quai|chef de quai|responsable de quai|agent de tri|trieur|dispatcheur|agent de trafic|transit maritime|(?:responsable|adjoint|agent|charg[eé])\s+d['’]exploitation|coordinateur\s+de\s+flux|douane|ordonnancement|(?:agent|responsable|gestionnaire)\s+(?:gestion\s+des\s+|de\s+)?stocks?|agent\s+de\s+r[eé]ception|r[eé]ceptionnaire(?!\s+v[eé]hicules?)|(?:conseiller|charg[eé])\s+(?:de\s+|en\s+)?livraison|employ[eé](?:\s+de)?\s+r[eé]serve/i.test(t) },
    ],
  },
  {
    category: "sante_social",
    categoryLabel: "Santé, Social & Éducation",
    subs: [
      { key: "medical", label: "Médical, Pharma & Soins", test: (t: string) => /infirmi(er|ère)|m[eé]decin|chirurgien|dentiste|stomatologue|implantologue|dosim[eé]triste|chef de bloc|(?<![a-zàâäéèêëïîôöùûüç])orl(?![a-zàâäéèêëïîôöùûüç])|(?:ortho|p[eé]do|endo|paro)dontiste|(?:cardio|pneumo|ophtalmo|gyn[eé]co|dermato|neuro|rhumato|endocrino|radio|uro|n[eé]phro|gastro(?:[- ]ent[eé]ro)?|h[eé]mato|onco|podo|ost[eé]o|angio?|allergo)logue|oftalmologo|p[eé]diatre|psychiatre|g[eé]riatre|anesth[eé]siste|sage-femme|ergoth[eé]rapeute|psychomotricien|di[eé]t[eé]ticien|opticien|optom[eé]triste|(?:audio|ortho|podo-?ortho|oculo)?proth[eé]siste(?!\s+ongulaire)|[eé]pith[eé]siste|orthop[eé]d(?:iste|ie|ique)|orth[eé](?:siste|se)|orthoptiste|ost[eé]opathe|chiropracteur|aide-soignant|aide m[eé]dico-psychologique|aide aux personnes [aâ]g[eé]e?s?|agents? de soins|unit[eé]\s+de\s+soins|agent de st[eé]rilisation|soins?\s+[aà]\s+domicile|soignant|\bide\b|\bibode\b|\bidec\b|\baes\b|\basd\b|\basg\b|\bamp\b|ehpad|clinique|h[oô]pital|hospitalier|addictologie|(?<![a-zàâäéèêëïîôöùûüç])dentaire(?![a-zàâäéèêëïîôöùûüç])|pharmaceutique|pharmaci|pr[eé]parateur en pharmacie|assistant(?:e)?\s+de\s+soins|g[eé]rontolog|alzheimer|(?<![a-zàâäéèêëïîôöùûüç])kin[eé](?:sith[eé]rapeute)?(?![a-zàâäéèêëïîôöùûüç])|orthophon|psychologue|radiologie|radio-?scanner|\bmerm\b|manipulateur\s+(?:en\s+radiologie|radio|irm)|ambulanci(er|ère)|brancardier|m[eé]dical|m[eé]dico[- ]?socia|m[eé]dic(?:o|aux)[-\s]*techniques?|(?<![a-zàâäéèêëïîôöùûüç])sant[eé](?![a-zàâäéèêëïîôöùûüç])|patient activation/i.test(t) },
      { key: "travail_social", label: "Travail social, Éducatif & Insertion", test: (t: string) => /travailleu(?:r|se)\s+sociale?|assistant(?:\(e\)|e)?\s+(?:de\s+service\s+)?social(?:\(e\)|e)?|(?:m[eé]diat(?:eur|rice)|r[eé]f[eé]rent|intervenant|coordinateur|suivi|p[oô]le)\s+sociale?|\b(?:decesf|cesf|dees|deass|deme|caferuis|cafdes)\b|[eé]conomie sociale et familiale|[eé]ducat(?:eur|rice)(?!\s+de\s+jeunes\s+enfants)|services?\s+[eé]ducatifs?|personnel [eé]ducatif|protection des majeurs|majeurs prot[eé]g[eé]s|\bmjpm\b|planning familial|espace de rencontre|pension de famille|m[eé]diat(?:eur|rice)\s+(?:scientifique|de\s+quartier|transport)|m[eé]diation|correspondant\s+de\s+nuit|agent\s+d['’]ambiance|r[eé]f[eé]rent(?:\/e)?\s+de\s+parcours|ma[iî]tre(?:sse|\.?sse)? de maison|samu social|\baesh\b|accompagnant|accompagnateur|visiteur de nuit|vie [eé]tudiante|centre carri[eè]re|service civique|b[eé]n[eé]volat|secours catholique|scolarit[eé]|assistant(?:e|\(e\))?\s+socio[- ]?[eé]ducatif|impact social/i.test(t) },
      { key: "petite_enfance", label: "Petite Enfance & Garde d'enfants", test: (t: string) => /garde (?:de\s+\d+\s+)?d?'?enfants?|nounou|nanny|baby[- ]?sitter|babysit|childcare|petite enfance|(?:micro-?)?cr[eè]che|halte[- ]?garderie|accueil\s+du\s+jeune\s+enfant|\beaje\b|pu[eé]ricult(?:rice|eur|ure)|auxiliaire\s+de\s+pu[eé]riculture|\b(?:deap|deeje|eje|aepe)\b|[eé]ducat(?:eur|rice)\s+de\s+jeunes\s+enfants|atsem|assistant(?:e|\(e\))?\s+maternel(?:le)?/i.test(t) },
      { key: "aide_domicile", label: "Aide à domicile & Accompagnement de vie", test: (t: string) => /aide [aà] domicile|aide de vie|intervenant [aà] domicile|agent de portage|portage de repas|agent d['’]accompagnement|assistance [aà] la mobilit[eé]|dame de compagnie|au?xil?i?aire de vie|assistant(?:e|\(e\))?\s+de\s+vie|\b(?:advf|deaes|deavs)\b/i.test(t) },
      { key: "education", label: "Enseignement, Formation & Animation", test: (t: string) => /enseignant|professeur|\bprof\b|coach\s+vocal|coaching\s+vocal|professeur\s+de\s+chant|donner des cours|cours\s+(?:particuliers?|[aà]\s+domicile|de\s+(?:maths?|math[eé]matiques|fran[cç]ais|anglais|physique|chimie|svt|musique|piano|guitare|chant))|aide\s+aux\s+devoirs|r[eé]p[eé]titeur|tutorat|soutien scolaire|format(?:eur|[- ]?rice)|responsable formation|centre de formation|[eé]cole\s+de\s+langues?|s[eé]jours?\s+linguistiques?|\bfle\b|business school|admissions officer|p[eé]dagogique|moniteur(?!\s+(?:sportif|d['’]auto|auto-?[eé]cole))|surveillant.*(?:examens?|internat|nuit)|animateur(?!\s+sportif)|animation|scolaire|p[eé]riscolaire/i.test(t) },
      { key: "animalier", label: "Animalier, Vétérinaire & Toilettage", test: (t: string) => /v[eé]t[eé]rinaire|\basv\b|auxiliaire sp[eé]cialis[eé] v[eé]t[eé]rinaire|toiletteu(?:r|se)|animalier|animalerie|soigneur animalier|pension canine|\b[eé]leveur(?:s|se|ses)?\b|palefrenier|zootechnie/i.test(t) },
    ],
  },
  {
    category: "services_nature",
    categoryLabel: "Services, Beauté, Sport & Nature",
    subs: [
      { key: "coiffure", label: "Coiffure & Barber", test: (t: string) => /coiff(eur|euse|ant)|coiffure|barber|barbi(?:er|[eè]re)|salon de coiffure|coloriste|perruquier/i.test(t) },
      { key: "esthetique", label: "Beauté, Esthétique & Bien-être", test: (t: string) => !/agent\s+de\s+s[eé]curit[eé]|protectrice\s+des\s+animaux|\brefuge\b|animali[eè]r|\b(?:chiens?|chats?|animaux)\b/i.test(t) && /esth[eé]ti(cien|cienne)|institut de beaut[eé]|beaut[eé]|parfumerie|parfum|make[- ]?up|maquillage|ambassadrice?.*(?:beaut[eé]|parfum|soin)|animatrice.*(?:make[- ]?up|parfum|soin|beaut[eé])|cosm[eé]tique|\bspa\b|masseuse|masseur(?!\s*[-]?\s*kin[eé])|massage|praticien(?:ne)?\s+(?:en\s+)?(?:massage|bien[- ]?[eê]tre|spa|laser|[eé]pilation|esth[eé]tique)|[eé]pilation\s+laser|onglerie|proth[eé]siste\s+ongulaire|bien[- ]?[eê]tre|couturier/i.test(t) },
      { key: "sport", label: "Sport, Fitness & Coaching", test: (t: string) => !/vendeur|conseiller de vente|h[oô]te(?:sse)?\s+de\s+caisse|caissier|magasin|rayon|pr[eé]parateur de commandes|cariste|m[eé]decin|kin[eé]|journaliste|paris sportifs|agent d['’]entretien|femme de chambre|r[eé]ceptionniste/i.test(t) && /coach sportif|coaching sportif|[eé]ducateur sportif|animateur sportif|moniteur sportif|ma[iî]tre[- ]?nageur|\bbpjeps\b|\bdejeps\b|pr[eé]parateur physique|personal trainer|(?:coach|instructeur|prof(?:esseur)?|moniteur|animateur)\s+(?:de\s+)?(?:sport|fitness|pilates|yoga|padel|tennis|natation|gymnast\w*|crossfit|musculation|zumba|aquagym|escalade|voile|ski|plong[eé]e)|professeur\s+d['’]eps|\beps\b|pratique sportive|acc[eè]s au sport|nageur[- ]?sauveteur/i.test(t) },
      { key: "agri", label: "Agriculture, Espaces verts & Art floral", test: (t: string) => /fleuriste|art\s+floral|jardinier|paysagiste|espaces verts|[eé]lagueur|elagueur|arboriste|arboricole|ouvrier agricole|ostr[eé]icole|tractoriste|tailleur de vigne|vigne|viticul|p[eé]pini[eè]r(?:e|iste)|service bois|forestier/i.test(t) },
      { key: "proprete", label: "Propreté, Nettoyage & Entretien", test: (t: string) => /nettoyage|nettoiement|assainissement|ripeur|ripper|collecte de d[eé]chets|tri des d[eé]chets|agent d['’]entretien|employ[eé] de maison|ling[eè]re|\blinger\b|lingerie|agent d['’]accueil d[eé]chetterie|propret[eé]|\bm[eé]nage\b|\bm[eé]nag[eè]re?s?\b|laveur|agent\s+polyvalent\s+(?:d['’]entretien|de\s+nettoyage|de\s+propret[eé])|aide [aà] domicile|auxiliaire\s+de\s+m[eé]nage|(?:femme|valet(?:\s*[\/\-]\s*femme)?)\s+de\s+chambre/i.test(t) },
      { key: "services", label: "Services généraux, Multiservices & Gardiennage", test: (t: string) => /agent de services?(?!\s+civique)|agent multiservices|facility manager|agent technique(?: et entretien)?|ouvrier d['’]entretien|factotum|porteur(?:\s*-\s*porteuse)? fun[eé]raire|gardien|services g[eé]n[eé]raux|agent\s+polyvalent\s+des\s+services\s+g[eé]n[eé]raux|ouvrier(?:e)?\s+polyvalent(?:e)?|[eé]quipier\s+lieux\s+publics/i.test(t) },
    ],
  },
  {
    category: "admin_rh",
    categoryLabel: "Admin, Compta, Juridique, RH & Public",
    subs: [
      { key: "juridique", label: "Juridique, Notariat & Conformité", test: (t: string) => /juriste|juridique|notaire|avocat|clerc|formaliste|paralegal|\blegal\b|labor relations|\bdpo\b|conformit[eé]|compliance|huissier|commissaire de justice|droit\s+(?:des\s+affaires|social|immobilier|public|fiscal)/i.test(t) },
      { key: "admin", label: "Administration, Secrétariat & Achats", test: (t: string) => /assistant(?:e|\(e\)|\/e)?\s+(?:administrati\w*|de\s+gestion|gestion|de\s+direction|direction|achats?|back[- ]?office|polyvalent(?:e|\(e\))?(?:\s+administrati\w*)?)|secr[eé]taire(?!\s+m[eé]dical)|cadre d['’]administration|gestion administrative|conseiller de gestion|gestion d['’]entreprises?|gestionnaire\s+(?:administrati\w*|contrats?|march[eé]s?|achats?|de\s+dossiers?)|contract manager|achats|acheteur|approvisionneur|administratif|chef de mission|directeur de mission|directeur d['’][eé]tablissement|pr[eé]visionniste|price analyst|responsable de dossiers|documentaliste|assistant(?:e)?\s+(?:d['’]agence|relation entreprise)/i.test(t) },
      { key: "compta", label: "Comptabilité, Paie & Contrôle de gestion", test: (t: string) => /assistant(?:e|\(e\)|\/e)?\s+(?:comptable|compta|facturation|recouvrement|paie)|comptable|comptabilit[eé]|contr[oô]leu(?:r|se)(?:\s*\/\s*contr[oô]leuse)?\s+(?:de\s+gestion|interne)|contr[oô]le\s+de\s+gestion|business controller|gestion financi[eè]re|ing[eé]nierie financi[eè]re|recouvrement|facturation|\bpaie\b|gestionnaire\s+(?:comptable|compta|facturation|recouvrement|cr[eé]dit|paie|financi[eè]r(?:e)?)|chief financial officer|\bcfo\b(?!\s*[/\-]\s*cfa|\s+cfa|.*(?:[eé]lectric|courant|cvc|btp))|\braf\b|\bdaf\b|fond[eé] de pouvoir|[eé]conomiste(?!\s+(?:de\s+la\s+)?(?:construction|b[aâ]timent|btp))|montage financ|auditeur\s+(?:junior|senior|confirm[eé]|financier|comptable|interne|externe|bancaire|patrimonial|l[eé]gal)/i.test(t) },
      { key: "service_public", label: "Service Public & Collectivités", test: (t: string) => /mairie|collectivit[eé]\s+(?:territoriale|locale)|cni passeport|france services|agence postale|service public|service [aà] l['’]usager|police municipale|[eé]tat civil|recenseur|recensement|administrateur ad'hoc|commune de nice|sipj|dipn\s*06/i.test(t) },
      { key: "defense", label: "Armée & Défense", test: (t: string) => /minist[eè]re des arm[eé]es|arm[eé]e de l['’]air|arm[eé]e de terre|marine nationale|l[eé]gion [eé]trang[eè]re|gendarme(?:rie)?|pilote de chasse|pilote d['’]h[eé]licopt[eè]re|pilote de transport|parachutiste|sp[eé]cialiste drone|fusilier|militaire|sous[- ]?officier|r[eé]serviste|\bcirfa\b|\bcnmss\b|\bdga\b/i.test(t) },
      { key: "rh", label: "RH, Recrutement & Insertion", test: (t: string) => /ressources humaines|\brh\b|\bhr\s+business\s+partner\b|\bhrbp\b|assistant(?:e)?\s+formation|recrutement|recruteur|recruiter|talent acquisition|gestionnaire paie|conseiller(?:\(ère\)|ère)?\s+emploi|consultant emploi|insertion/i.test(t) },
      { key: "direction", label: "Direction & Management d'équipe", test: (t: string) => !/(?:assistant(?:e|\(e\)|\/e)?|secr[eé]taire|attach[eé](?:\(e\)|e)?)\s+de\s+direction/i.test(t) && /\b(?:directeur(?:\(trice\)|\.?trice)?|directrice|chef\s+d['’][eé]quipe|chef\s+de\s+(?:site|agence|service|d[eé]partement|secteur|rayon|ventes|salle|quai|poste|centre|atelier|chantier)|chef\s+d['’]entreprise|responsable\s+(?:d['’][eé]quipe|de\s+site|de\s+magasin|de\s+bureau|de\s+service|d['’]agence|d['’]exploitation|de\s+salle|de\s+quai|de\s+r[eé]gion|de\s+secteur|de\s+centre|d['’][eé]tablissement|des\s+op[eé]rations)|team\s*lead|tech\s*lead|head\s+of|manager\s+d['’][eé]quipe|encadrement\s+d['’][eé]quipe|management\s+d['’][eé]quipe|superviseur|contrema[iî]tre|office\s+manager|store\s+manager|department\s+manager|franchis[eé])\b/i.test(t) },
    ],
  },
  {
    category: "immo_banque",
    categoryLabel: "Immobilier, Banque & Assurance",
    subs: [
      { key: "immo", label: "Immobilier, Syndic & Copropriété", test: (t: string) => /immobilier|immo(?:bili[eè]re)?\b|gestion locative|locatif|gestionnaire d['’]immeubles?|charges?\s+locatives?|copropri[eé]t[eé]|syndic|mandataire|diagnostics? immobiliers?|agent(?:\(e\))?\s+de\s+visites?|transaction habitation|responsable de r[eé]sidence|responsable de programmes|r[eé]sidence [eé]tudiante|agent[·.]?e de proximit[eé]|responsable de proximit[eé]|foncier|fonci[eè]res?|urbanisme/i.test(t) },
      { key: "banque", label: "Banque, Assurance & Finance", test: (t: string) => /conseiller(?:\(ère\)|ère)?\s*(?:-\s*ere\s*)?(?:bancaire|patrimonial|mutualiste|en\s+gestion\s+(?:de|du)\s+patrimoine|(?:client[eè]le|accueil)\s+(?:des\s+)?(?:particuliers|professionnels|entreprises|en\s+banque|bancaire))|banqu(?:e|ier)|assurance(?!\s+qualit[eé])|[eé]pargne|(?<!maison\s+de\s+)retraite|risk manager|gestion de patrimoine|courtier|charg[eé](?:\(e\)|e)?\s+de\s+client[eè]le\s+(?:des\s+)?(?:particuliers|professionnels|entreprises|bancaire|en\s+banque)|charg[eé]\s+d'indemnisation|souscription iard|expert dommage|centre d'affaires|financements?\s+structur[eé]s|fp&a|sinistres?|audit(?:\s+(?:financier|comptable|interne|externe|bancaire|patrimonial|de\s+gestion|l[eé]gal))|auditeur(?:\(trice\)|trice)?\s+(?:financier|comptable|interne|externe|bancaire|patrimonial|l[eé]gal)|financier|portfolio manager|pr[eé]voyance|analyse des risques/i.test(t) },
    ],
  },
  {
    category: "btp_industrie",
    categoryLabel: "BTP, Ingénierie & Industrie",
    subs: [
      { key: "btp_etudes", label: "Architecture, BIM & Bureau d'Études", test: (t: string) => /projeteur|dessinateur(?!(?:.*pcb|.*[eé]lectronique))|architecture(?!\s+(?:logicielle|syst[eè]me|si|cloud|data|ia|r[eé]seau|applicative))|architecte(?!\s+(?:ia|data|donn[eé]es|bi|cloud|logiciel|applicatif|technique|solutions?|web|mobile|r[eé]seau|syst[eè]mes?|s[eé]curit[eé]|cybers[eé]curit[eé]|infra(?:structure)?|\bsi\b|\bit\b))|g[eé]om[eè]tre|m[eé]treur|[eé]conomiste\s+(?:de\s+la\s+)?(?:construction|b[aâ]timent|btp)|bureau (?:d['’])?[eé]tudes(?!(?:\s+[eé]lectronique|\s+informatique|\s+logiciel))|charg[eé] d['’][eé]tudes(?:\s+(?:btp|vrd|cvc|g[eé]nie|structure|b[aâ]timent|prix|travaux))?|[eé]tudes? de prix|ma[iî]trise\s+(?:d['’])?ouvrage|\bamoa?\b|\bdev[iy]seur\b|coordonnateur sps|\bcsps\b|\bbim\b|certificats?\s+d['’][eé]conomie\s+d['’][eé]nergie|\bcee\b|efficacit[eé]\s+[eé]nerg[eé]tique|audit\s+[eé]nerg[eé]tique/i.test(t) },
      { key: "btp_elec_cvc", label: "CVC, Électricité, Plomberie & Énergie", test: (t: string) => /plombier|plomberie|[eé]lectrici(?:en|t[eé])|c[aâ]bleur|\bcvc|\bcvcd|\bcfa\b|\bcfo\b|g[eé]nie [eé]lectrique|g[eé]nie climatique|[eé]clairage public|frigoriste|chauffagiste|ventilation|climati(?:cien|sation)|\birve\b|fibre optique|tuyauterie|tuyauteur|calorifugeur|ascenseurs?|rechercheur de fuites|batteur tuyau/i.test(t) },
      { key: "btp", label: "Chantier, Gros Œuvre & Second Œuvre", test: (t: string) => /\bbtp\b|\bvrd\b|\btp\b|ma[çc]on|coffreur|tailleur de pierre|man(?:oe|œ|o)uvre|terrassier|pelleteur|cylindreur|marbrier|agenceur|solier|ferrailleur|grutier|cordiste|(?:aide\s+|chef\s+)?sondeur|dallagiste|staffeur|[eé]chafaudeur|scaphandrier|ouvrier des fondations|charpente m[eé]tallique|construction m[eé]tallique|expert construction|menuisier(?!.*vendeur)|m[eé]tallier|t[oô]lier|peintre(?!\s*(?:automobile|carrossier|en\s*carrosserie))|chantier|conducteur de travaux|ma[iî]trise d['’]oeuvre|d[eé]tection r[eé]seaux|charpentier|eau potable|centraliste|travaux(?!\s*pratiques)|couvreur|couverture|fa[çc]adier|r[eé]gleur d['’]enrob[eé]|poseur|[eé]tanch(?:eur|euse|[eé]it[eé])|bardeur|plaquiste|zingu?eur|canalisateur|carrel(?:eur|age)(?!.*show\s*room)|serrurier|r[eé]novation|r[eé]habilitation|ch[aâ]teaux? d['’]eau|b[aâ]timent|b[aâ]tisseur|am[eé]nagement int[eé]rieur|expert s[eé]cheresse|signalisation horizontale/i.test(t) },
      { key: "industrie", label: "Industrie, Production, Usinage & Maintenance", test: (t: string) => /technicien(?!\s+(?:de\s+|du\s+)?(?:spectacle|son|lumi[eè]re|sc[eè]ne|audiovisuel|vid[eé]o|th[eé][aâ]tre|cin[eé]ma|informatique|r[eé]seau|syst[eè]mes?|support|helpdesk))|maintenance|\br[eé]parat(?:eur|rice)|portes?\s+automatiques?|ing[eé]nieur(?!\s+(?:commercial|d['’]affaires|avant[- ]?vente|ventes?|logiciel|informatique|dev|devops|java|python|web|cloud|data|ia|r[eé]seau|syst[eè]mes?|cybers[eé]curit[eé]|bi))|ing[eé]nierie|op[eé]rateur|usinage|usineur|machiniste(?!.*(?:laveur|vitres|propret[eé]|nettoyage|autolaveuse|sc[eè]ne|th[eé][aâ]tre|spectacle|bus|tramway|receveur))|fraiseur|programmeur cnc|perceur|soudeur|soudage|[eé]lectrom[eé]canicien|chaudronnier|m[eé]canicien|m[eé]canique|atelier|production|\bindustrie\b|industriel|industrialisation|automatis|process|automaticien|[eé]lectronicien|hydraulicien|atomicien|chalumiste|nacelliste|[eé]lingueur|monteur|tourneur|stratifieur|r[eé]gleur|cisailleur|plieur|t[oô]lerie|imprimeur|massicotier|ouvrier de chai|agent de chai|(?:agent|employ[eé])e?\s+de\s+conditionnement|mouleuse|salaison|haloir|supervision linky|fabrication|ligne cms|con?duct(?:eur|rice) de ligne|\bivvq\b|metteur au point|multitechniques?|coordinateur technique|relev[eé]\s+compteurs|r[eé]seau(?:x)? d['’]eau|station d['’][eé]puration|traitement des eaux|installateur|concepteur (?:outillage|[eé]lectrique|machines|carte|sch[eé]mas)|hardware|propulsion|rtl designer|mechanical.*engineer|accastilleur|\bnaval\b|acoustique|gain(?:ier|eur)|agroalimentaire|\br&d\b|mod[eé]lisation|responsable technique|sous[- ]syst[eè]me|pr[eé]parateur m[eé]thodes|agent d['’][eé]tude technique|gestionnaire de configuration|responsable projet [eé]lectrique|[eé]quipements [eé]lectriques|\bcotech\b|programmeur cfao|\bcatia\b|traitement de surface|metteur au bain|ferroviaire|system design|r&d|research and development|pr[eé]parateur\s+structure/i.test(t) },
      { key: "auto", label: "Automobile, Carrosserie & Mécanique auto", test: (t: string) => /carrossier|pneumatique|automobile|centre auto|v[eé]hicules? d['’]occasion|r[eé]ceptionnaire v[eé]hicules?|pr[eé]parateur\s+(?:de\s+)?(?:voitures?|v[eé]hicules?|auto)|pi[eè]ces de rechange|m[eé]canicien\s+auto/i.test(t) },
      { key: "qualite_labo", label: "Qualité, QSE & Laboratoire", test: (t: string) => /qualit[eé]|\bq?hse\b|\bqse\b|hygi[eè]ne\s+et\s+s[eé]curit[eé]|hygi[eè]ne[, ]+s[eé]curit[eé](?:[, ]+et)?[, ]+environnement|pr[eé]vention\s+des\s+risques|radioprotection|charg[eé] d['’]essais|mesures physiques|laboratoire|m[eé]trolog(?:ie|ue)|examens non destructifs|contr[oô]leur (?:tridimensionnel|dimensionnel)|project quality|quality industrial|syst[eè]me de management int[eé]gr[eé]/i.test(t) },
    ],
  },
  {
    category: "tourisme",
    categoryLabel: "Tourisme, Événementiel, Culture & Loisirs",
    subs: [
      { key: "accueil_billetterie", label: "Accueil, Conciergerie & Billetterie", test: (t: string) => /agent d['’]accueil|accueil\s+(?:centre\s+commercial|site|entreprise|public)|charg[eé] d['’]accueil|conseiller(?:\(ère\)|ère)?\s+(?:d['’]\s*)?accueil|concierge(?:rie)?|guest\s+relations?|h[oô]te(?:\s+h[oô]tesse|\s*\/\s*h[oô]tesse)?\s+(?:d['’]?)?accueil|h[oô]tesse d['’]accueil|h[oô]te(?:sse)?\s+[eé]v[eé]nementiel(?:le)?|standardiste|billetterie|agent\s+de\s+billetterie|guichetier|placier|agent\s+de\s+cin[eé]ma|employ[eé]\s+polyvalent\s+de\s+cin[eé]ma|contr[oô]l(?:e|eur|euse)\s+(?:des?\s+)?(?:tickets?|billets?|acc[eè]s)|\bouvreu(?:r|se)s?\b|stadier|croupier|casino|machines?\s+[àa]\s+sous|jeux\s+de\s+table|contr[oô]leur aux entr[eé]es|relations avec le public/i.test(t) },
      { key: "tourisme_voyage", label: "Tourisme, Voyage & Yachting", test: (t: string) => /touris|voyage|forfaitiste|croisi[eè]re|tour[- ]op[eé]rateur|agence de voyage|camping|conseiller\s+en\s+s[eé]jour|animateur\s+(?:de\s+)?(?:camping|club|soir[eé]e)|guide\s+(?:touristique|conf[eé]rencier|accompagnateur|de\s+voyage)|agent de r[eé]servation|r[eé]servation|plagiste|yacht|deckhand|steward(?:ess|\(ess\))?|matelot|skipper|bosun/i.test(t) },
      { key: "event", label: "Événementiel, Culture & Spectacle", test: (t: string) => /[eé]v[eéè]nement(?:iel)?|mahola|festival|cin[eé]ma|concert|salle\s+de\s+spectacle|mus[eé]e|exposition|op[eé]rateur\s+d['’]attractions?|agent\s+de\s+loisirs|figurant|com[eé]dien(?:ne)?s?|\bacteur\b|\bactrice\b|\bartiste\b|m[eé]diat(?:eur|rice)\s+culturel|culturel(?:le)?|lecture publique|biblioth[eè]que|biblioth[eé]caire|m[eé]diath[eè]que|th[eé][aâ]tre|spectacle|r[eé]gisseur|backliner|conservatoire|galerie d['’]art|archiviste|sc[eé]nographe|patrimoine\s+(?:culturel|historique)|monuments?\s+historiques?|montage\s+de\s+stands?/i.test(t) },
    ],
  },
  {
    category: "autre",
    categoryLabel: "Autres secteurs",
    subs: [
      { key: "autre", label: "Autres métiers", test: () => false },
    ],
  },
];

export const ALL_METIER_KEYS = JOB_TAXONOMY.flatMap((c) => c.subs.map((s) => s.key));

export const CONTRACT_OPTIONS = [
  { key: "cdi", label: "CDI" },
  { key: "cdd", label: "CDD" },
  { key: "interim", label: "Intérim" },
  { key: "alternance", label: "Alternance" },
  { key: "stage", label: "Stage" },
  { key: "stage_lycee", label: "Stage de lycée" },
  { key: "freelance", label: "Freelance" },
  { key: "independant", label: "Indépendant" },
  { key: "franchise", label: "Franchise" },
  { key: "associe", label: "Associé" },
  { key: "fonctionnaire", label: "Fonctionnaire" },
  { key: "service_civique", label: "Service civique" },
  { key: "benevolat", label: "Bénévolat" },
] as const;

export const MODE_OPTIONS = [
  { key: "remote", label: "Full Remote" },
  { key: "hybrid", label: "Hybride" },
  { key: "onsite", label: "Sur site" },
] as const;

export const COMPANY_TYPE_OPTIONS = [
  { key: "startup", label: "Start-up" },
  { key: "agence", label: "Agence / Studio" },
  { key: "grand_groupe", label: "Grand Groupe / ESN" },
  { key: "pme", label: "PME / Local" },
] as const;

export const ALL_CONTRACTS = CONTRACT_OPTIONS.map((c) => c.key);
export const ALL_MODES = MODE_OPTIONS.map((m) => m.key);
export const ALL_COMPANY_TYPES = COMPANY_TYPE_OPTIONS.map((c) => c.key);
export const CONTRACT_LABELS: Record<string, string> = Object.fromEntries(
  CONTRACT_OPTIONS.map((c) => [c.key, c.label])
);
