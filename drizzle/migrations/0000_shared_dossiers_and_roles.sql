CREATE TYPE public.app_role AS ENUM ('employer', 'candidate');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  role public.app_role NOT NULL,
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users read own roles" ON public.user_roles FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;

CREATE TABLE public.employer_emails (email text PRIMARY KEY);
GRANT ALL ON public.employer_emails TO service_role;
ALTER TABLE public.employer_emails ENABLE ROW LEVEL SECURITY;
INSERT INTO public.employer_emails (email) VALUES ('edapaldanson@gmail.com');

CREATE OR REPLACE FUNCTION public.assign_roles_for_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'candidate') ON CONFLICT DO NOTHING;
  IF NEW.email_confirmed_at IS NOT NULL AND EXISTS (SELECT 1 FROM public.employer_emails WHERE lower(email) = lower(NEW.email)) THEN
    INSERT INTO public.user_roles (user_id, role) VALUES (NEW.id, 'employer') ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER on_auth_user_roles
AFTER INSERT OR UPDATE OF email_confirmed_at, email ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.assign_roles_for_user();

CREATE TABLE public.dossiers (
  id text PRIMARY KEY,
  owner_id uuid,
  data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX dossiers_owner_idx ON public.dossiers(owner_id);
GRANT SELECT, INSERT, UPDATE ON public.dossiers TO authenticated;
GRANT ALL ON public.dossiers TO service_role;
ALTER TABLE public.dossiers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Candidates read own dossiers" ON public.dossiers FOR SELECT TO authenticated USING (owner_id = auth.uid());
CREATE POLICY "Employers read all dossiers" ON public.dossiers FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'employer'));
CREATE POLICY "Candidates create own dossiers" ON public.dossiers FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid());
CREATE POLICY "Candidates update own dossiers" ON public.dossiers FOR UPDATE TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
CREATE POLICY "Employers update dossiers" ON public.dossiers FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'employer')) WITH CHECK (public.has_role(auth.uid(), 'employer'));

CREATE OR REPLACE FUNCTION public.guard_dossier_changes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  is_employer boolean := public.has_role(auth.uid(), 'employer');
  old_status text;
  new_status text := NEW.data->'review'->>'status';
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF new_status IS DISTINCT FROM 'draft' THEN RAISE EXCEPTION 'New dossiers must start as draft'; END IF;
    NEW.data := jsonb_set(NEW.data, '{id}', to_jsonb(NEW.id));
    RETURN NEW;
  END IF;
  IF NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.id <> OLD.id THEN
    RAISE EXCEPTION 'Dossier ownership cannot be changed';
  END IF;
  old_status := OLD.data->'review'->>'status';
  IF NOT is_employer AND (NEW.data->'review') IS DISTINCT FROM (OLD.data->'review') THEN
    IF NOT (old_status IN ('draft', 'rejected') AND new_status = 'submitted') THEN
      RAISE EXCEPTION 'Only employers can record review decisions';
    END IF;
    NEW.data := jsonb_set(NEW.data, '{review}', jsonb_build_object('status', 'submitted', 'reviewer', NULL, 'note', ''));
  END IF;
  NEW.data := jsonb_set(NEW.data, '{id}', to_jsonb(NEW.id));
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER guard_dossier BEFORE INSERT OR UPDATE ON public.dossiers
FOR EACH ROW EXECUTE FUNCTION public.guard_dossier_changes();

INSERT INTO public.dossiers (id, owner_id, data, created_at) VALUES
('CND-AMANI01', NULL, '{"id":"CND-AMANI01","createdAt":"2026-11-18T09:12:00Z","identity":{"docType":"unhcr","fileName":"refugee_cert.jpg","extracted":{"fullName":"Amani Mugisha","docNumber":"KAK-24-118903","dob":"1996-03-14","nationality":"DR Congo","expiry":"2028-06-30"},"authenticity":"passed","authenticityScore":96,"sanctions":"passed","pep":"passed"},"tax":{"residency":"resident","kraPin":"A012345678Z","countryOfResidence":"Kenya","foreignTin":"","treatyClaim":false,"w8Signature":"","w8SignedAt":null},"payout":{"rail":"mpesa","mpesaPhone":"+254712345678","mpesaName":"AMANI MUGISHA","mpesaVerified":"passed","bank":"","accountNumber":"","branchCode":"","accountName":"","provider":"Wise","currency":"USD","email":"","payoutVerified":"passed"},"review":{"status":"submitted","reviewer":null,"note":""},"audit":[{"at":"2026-11-18T09:12:00Z","actor":"System","action":"Onboarding file opened"},{"at":"2026-11-18T09:15:00Z","actor":"Candidate","action":"Uploaded UNHCR Refugee Registration Certificate"},{"at":"2026-11-18T09:15:04Z","actor":"OCR Engine","action":"Extracted 5 fields (confidence 96%)"},{"at":"2026-11-18T09:15:09Z","actor":"Screening","action":"Sanctions (UN/OFAC/EU) & PEP screening clear"},{"at":"2026-11-18T09:20:00Z","actor":"Candidate","action":"KRA PIN A012345678Z validated"},{"at":"2026-11-18T09:24:00Z","actor":"M-Pesa","action":"Account name match: AMANI MUGISHA"},{"at":"2026-11-18T09:25:00Z","actor":"Candidate","action":"Dossier submitted for employer review"}]}'::jsonb, '2026-11-18T09:12:00Z'),
('CND-SOFIA02', NULL, '{"id":"CND-SOFIA02","createdAt":"2026-11-20T14:02:00Z","identity":{"docType":"passport","fileName":"passport.pdf","extracted":{"fullName":"Sofia Lindqvist","docNumber":"SE7731204","dob":"1990-11-02","nationality":"Sweden","expiry":"2031-01-15"},"authenticity":"passed","authenticityScore":99,"sanctions":"passed","pep":"passed"},"tax":{"residency":"non_resident","kraPin":"","countryOfResidence":"Sweden","foreignTin":"19901102-1234","treatyClaim":true,"w8Signature":"Sofia Lindqvist","w8SignedAt":"2026-11-20T14:20:00Z"},"payout":{"rail":"multicurrency","mpesaPhone":"","mpesaName":"","mpesaVerified":"pending","bank":"","accountNumber":"","branchCode":"","accountName":"","provider":"Wise","currency":"EUR","email":"sofia@example.se","payoutVerified":"passed"},"review":{"status":"approved","reviewer":"HR — Nairobi Office","note":"Class D permit ref on file."},"audit":[{"at":"2026-11-20T14:02:00Z","actor":"System","action":"Onboarding file opened"},{"at":"2026-11-20T14:05:00Z","actor":"Candidate","action":"Uploaded Passport"},{"at":"2026-11-20T14:20:00Z","actor":"Candidate","action":"W-8BEN e-signed (treaty benefits claimed)"},{"at":"2026-11-20T14:26:00Z","actor":"Wise","action":"EUR virtual account linked"},{"at":"2026-11-20T14:30:00Z","actor":"Candidate","action":"Dossier submitted for employer review"},{"at":"2026-11-21T08:00:00Z","actor":"HR — Nairobi Office","action":"Onboarding approved"}]}'::jsonb, '2026-11-20T14:02:00Z'),
('CND-JUMA03', NULL, '{"id":"CND-JUMA03","createdAt":"2026-11-23T11:00:00Z","identity":{"docType":"national_id","fileName":"id_front.jpg","extracted":{"fullName":"Juma Otieno","docNumber":"32145678","dob":"1999-07-21","nationality":"Kenya","expiry":"—"},"authenticity":"flagged","authenticityScore":61,"sanctions":"passed","pep":"passed"},"tax":{"residency":null,"kraPin":"","countryOfResidence":"","foreignTin":"","treatyClaim":false,"w8Signature":"","w8SignedAt":null},"payout":{"rail":null,"mpesaPhone":"","mpesaName":"","mpesaVerified":"pending","bank":"","accountNumber":"","branchCode":"","accountName":"","provider":"Wise","currency":"USD","email":"","payoutVerified":"pending"},"review":{"status":"submitted","reviewer":null,"note":""},"audit":[{"at":"2026-11-23T11:00:00Z","actor":"System","action":"Onboarding file opened"},{"at":"2026-11-23T11:03:00Z","actor":"OCR Engine","action":"Authenticity score 61% — hologram region unclear, manual review advised"},{"at":"2026-11-23T11:05:00Z","actor":"Candidate","action":"Dossier submitted for employer review"}]}'::jsonb, '2026-11-23T11:00:00Z');