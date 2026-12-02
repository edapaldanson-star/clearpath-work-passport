CREATE TABLE public.invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(24), 'hex'),
  invited_email text NOT NULL,
  job_title text NOT NULL,
  access_role public.app_role NOT NULL DEFAULT 'candidate',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked')),
  invited_by uuid NOT NULL,
  accepted_by uuid,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.invitations TO authenticated;
GRANT ALL ON public.invitations TO service_role;
ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Employers read invitations" ON public.invitations FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'employer'));
CREATE POLICY "Employers create invitations" ON public.invitations FOR INSERT TO authenticated
  WITH CHECK (invited_by = auth.uid() AND public.has_role(auth.uid(), 'employer'));
CREATE POLICY "Employers update invitations" ON public.invitations FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'employer'))
  WITH CHECK (public.has_role(auth.uid(), 'employer'));

CREATE OR REPLACE FUNCTION public.guard_invitation_changes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.invited_email := lower(trim(NEW.invited_email));
  NEW.job_title := trim(NEW.job_title);
  IF NEW.invited_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Enter a valid invitation email address';
  END IF;
  IF char_length(NEW.job_title) < 2 OR char_length(NEW.job_title) > 100 THEN
    RAISE EXCEPTION 'Job title must be between 2 and 100 characters';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.token := encode(gen_random_bytes(24), 'hex');
    NEW.status := 'pending';
    NEW.accepted_by := NULL;
    NEW.accepted_at := NULL;
    IF NEW.expires_at <= now() THEN RAISE EXCEPTION 'Invitation expiry must be in the future'; END IF;
    RETURN NEW;
  END IF;
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF public.has_role(auth.uid(), 'employer') THEN
    IF OLD.status <> 'pending' OR NEW.status NOT IN ('pending', 'revoked') THEN
      RAISE EXCEPTION 'Accepted invitations cannot be changed';
    END IF;
    IF NEW.token IS DISTINCT FROM OLD.token OR NEW.invited_email IS DISTINCT FROM OLD.invited_email
      OR NEW.invited_by IS DISTINCT FROM OLD.invited_by OR NEW.accepted_by IS DISTINCT FROM OLD.accepted_by
      OR NEW.accepted_at IS DISTINCT FROM OLD.accepted_at OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
      RAISE EXCEPTION 'Only the job title, access role and pending status can be changed';
    END IF;
  ELSE
    IF OLD.status <> 'pending' OR NEW.status <> 'accepted' OR NEW.accepted_by IS DISTINCT FROM auth.uid()
      OR NEW.accepted_at IS NULL OR NEW.token IS DISTINCT FROM OLD.token
      OR NEW.invited_email IS DISTINCT FROM OLD.invited_email OR NEW.job_title IS DISTINCT FROM OLD.job_title
      OR NEW.access_role IS DISTINCT FROM OLD.access_role OR NEW.invited_by IS DISTINCT FROM OLD.invited_by
      OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
      RAISE EXCEPTION 'You cannot change this invitation';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER guard_invitation BEFORE INSERT OR UPDATE ON public.invitations
FOR EACH ROW EXECUTE FUNCTION public.guard_invitation_changes();

CREATE OR REPLACE FUNCTION public.invitation_details(_token text)
RETURNS TABLE(job_title text, access_role public.app_role, status text, expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT i.job_title, i.access_role, i.status, i.expires_at
  FROM public.invitations i WHERE i.token = _token;
$$;
REVOKE ALL ON FUNCTION public.invitation_details(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.invitation_details(text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.accept_invitation(_token text)
RETURNS TABLE(job_title text, access_role public.app_role)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  invite public.invitations%ROWTYPE;
  user_email text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in to accept this invitation'; END IF;
  user_email := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  SELECT * INTO invite FROM public.invitations WHERE token = _token FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'This invitation link is invalid'; END IF;
  IF invite.status = 'accepted' AND invite.accepted_by = auth.uid() THEN
    RETURN QUERY SELECT invite.job_title, invite.access_role;
    RETURN;
  END IF;
  IF invite.status <> 'pending' THEN RAISE EXCEPTION 'This invitation is no longer active'; END IF;
  IF invite.expires_at <= now() THEN RAISE EXCEPTION 'This invitation has expired. Ask the employer for a new one.'; END IF;
  IF lower(invite.invited_email) <> user_email THEN
    RAISE EXCEPTION 'This invitation belongs to a different email address. Sign in with the invited email.';
  END IF;
  UPDATE public.invitations
    SET status = 'accepted', accepted_by = auth.uid(), accepted_at = now()
    WHERE id = invite.id;
  INSERT INTO public.user_roles (user_id, role) VALUES (auth.uid(), invite.access_role)
    ON CONFLICT (user_id, role) DO NOTHING;
  RETURN QUERY SELECT invite.job_title, invite.access_role;
END $$;
REVOKE ALL ON FUNCTION public.accept_invitation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.accept_invitation(text) TO authenticated;