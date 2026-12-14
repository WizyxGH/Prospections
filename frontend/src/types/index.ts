export interface ActiveOfferSummary {
  title: string;
  url: string;
  company?: string;
  source?: string;
  alt_sources?: { source: string; url: string }[];
  score?: number;
  contract?: string;
  remote?: string;
  rate?: string;
  summary?: string;
}

export interface ProspectMatchSummary {
  siren: string;
  name: string;
  status?: string;
  website?: string;
  emails?: string;
  score?: number;
  sector?: string;
  size?: string;
  decision_makers?: string;
  address?: string;
  city?: string;
  hq_address?: string;
  locations?: string[];
  latitude?: number | null;
  longitude?: number | null;
}

export interface NetworkConnection {
  name: string;
  company?: string;
  title?: string;
  linkedin_url?: string;
  connected_on?: string;
}

export interface Prospect {
  siren: string;
  name: string;
  score: number;
  sector?: string;
  naf?: string;
  size?: string;
  size_code?: string;
  city?: string;
  departement?: string;
  address?: string;
  hq_address?: string;
  locations?: string[];
  latitude?: number | null;
  longitude?: number | null;
  website?: string;
  careers_url?: string;
  linkedin?: string;
  emails?: string;
  phones?: string;
  decision_makers?: string;
  status?: string;
  notes?: string;
  education?: string;
  certifications?: string;
  experience_req?: string;
  skills_req?: string;
  details_snippet?: string;
  relances?: number;
  next_action_at?: string;
  updated_at?: string;
  email_subject?: string;
  email_1?: string;
  relance_1?: string;
  linkedin_message?: string;
  active_offer?: ActiveOfferSummary | null;
  network_connections?: NetworkConnection[];
  score_penalty?: number;
}

export interface NetworkContact {
  linkedin_url: string;
  name: string;
  company?: string;
  title?: string;
  city?: string;
  score: number;
  status?: string;
  notes?: string;
  education?: string;
  certifications?: string;
  experience_req?: string;
  skills_req?: string;
  details_snippet?: string;
  segment?: string;
  connected_on?: string;
  updated_at?: string;
  next_action_at?: string;
  photo_url?: string;
  avatar_url?: string;
  linkedin_message?: string;
  email_1?: string;
}

export interface Offer {
  id?: number;
  url: string;
  title: string;
  company: string;
  location?: string;
  latitude?: number | null;
  longitude?: number | null;
  remote?: string;
  contract?: string;
  offer_type?: string;
  source?: string;
  alt_sources?: { source: string; url: string }[];
  rate?: string;
  score: number;
  summary?: string;
  metier?: string;
  city?: string;
  published?: string;
  first_seen_at?: string;
  last_seen_at?: string;
  created_at?: string;
  status?: string;
  notes?: string;
  education?: string;
  certifications?: string;
  experience_req?: string;
  skills_req?: string;
  details_snippet?: string;
  details_fetched?: number | boolean;
  offer_flags?: string;
  logo_url?: string;
  is_new_discovery?: boolean;
  prospect_match?: ProspectMatchSummary | null;
  base_score?: number;
  score_penalty?: number;
}

export type ApplicationStatus =
  | "à_postuler"
  | "postulé"
  | "relancé"
  | "entretien"
  | "offre"
  | "refusé";

export type OfferStatus =
  | "nouveau"
  | "sauvegardé"
  | ApplicationStatus
  | "archivé"
  | "expiré"
  | "rejeté";

export interface OfferCounts {
  nouveau: number;
  sauvegardé: number;
  postulé: number;
  archivé: number;
  expiré: number;
  à_postuler?: number;
  relancé?: number;
  entretien?: number;
  offre?: number;
  refusé?: number;
}

export interface DismissedOffer {
  url: string;
  title: string;
  company: string;
  category?: string;
  reason?: string;
  reason_detail?: string;
  dismissed_at?: string;
  rejected_at?: string;
}

export interface RecommendationsData {
  disliked_companies: string[];
  disliked_keywords: string[];
  disliked_categories: string[];
  dismissed_offers: DismissedOffer[];
}

export interface NotificationSettings {
  push_enabled: boolean;
  email_enabled?: boolean;
  email_to?: string;
  min_score: number;
  alert_frequency?: "instant" | "daily" | "weekly" | string;
  sound_enabled: boolean;
  quiet_hours_enabled?: boolean;
  quiet_hours_start?: string;
  quiet_hours_end?: string;
  new_only?: boolean;
  favorite_expired_enabled?: boolean;
  contracts?: string[];
}

export interface UserProfile {
  education_level: "sans_diplome" | "cap_bep" | "bac" | "bac_2" | "bac_3" | "bac_5";
  diplomas: string[];
  licenses: string[];
  languages: string[];
  language_levels?: Record<string, string>;
  skills: string[];
  certifications: string[];
  has_portfolio: boolean;
  excluded_keywords: string[];
  excluded_companies?: string[];
  exclude_companies_completely?: boolean;
  experience_years: number;
  experience_level: "junior" | "mid" | "senior";
  pitch: string;
  home_address?: string;
  home_lat?: number | null;
  home_lng?: number | null;
}

export interface SearchAlert {
  id: string;
  name: string;
  query: string;
  city: string;
  radius: string;
  contracts: string[];
  modes?: string[];
  metiers?: string[];
  company_types?: string[];
  min_exp_years?: number;
  max_exp_years?: number;
  match_profile_exp?: boolean;
  min_tjm?: number;
  diploma?: "all" | "required" | "nobook" | "neutral" | string | string[];
  certifications?: "all" | string[];
  screen_type?: "all" | "screen" | "noscreen";
  work_time?: "all" | "fulltime" | "parttime";
  rqth?: "all" | "exclude" | "only";
  weekly_hours?: string;
  duration?: string;
  excluded_jobs?: string[];
  shift_type?: "all" | "day" | "night";
  replacement?: "all" | "only" | "exclude";
  weekend_work?: "all" | "no_weekend" | "weekend_only";
  start_date_min?: string;
  max_transit_min?: number;
  lang?: "all" | "fr" | "en" | string[];
  license?: "all" | "required" | "no" | string[];
  min_salary?: number;
  min_score: number;
  frequency: "instant" | "daily" | "weekly";
  enabled: boolean;
  created_at?: string;
}

export interface UserSettings {
  notifications: NotificationSettings;
  profile?: UserProfile;
  alerts?: SearchAlert[];
}

export type MainView = "search" | "favs" | "offer" | "company" | "settings" | "profile" | "alerts" | "notifications";
export type SearchScope = "crm" | "market";
export type CrmSortBy = "score" | "recent" | "name" | "recruiting";
export type MarketSortBy = "score" | "recent" | "start_date" | "rate" | "name" | "category";
export type CrmTargetType = "all" | "clients" | "esn";
