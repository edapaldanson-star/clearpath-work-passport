ALTER TABLE public.invitations
  ALTER COLUMN token SET DEFAULT (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''));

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
    NEW.token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    NEW.status := 'pending';
    NEW.accepted_by := NULL;
    NEW.accepted_at := NULL;
    IF NEW.expires_at <= now() THEN RAISE EXCEPTION 'Invitation expiry must be in the future'; END IF;
    RETURN NEW;
  END IF;
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Invitation identity and creation time cannot be changed';
  END IF;
  IF current_setting('app.accept_invitation', true) = OLD.id::text THEN
    IF OLD.status <> 'pending' OR NEW.status <> 'accepted' OR NEW.accepted_by IS DISTINCT FROM auth.uid()
      OR NEW.accepted_at IS NULL OR NEW.token IS DISTINCT FROM OLD.token
      OR NEW.invited_email IS DISTINCT FROM OLD.invited_email OR NEW.job_title IS DISTINCT FROM OLD.job_title
      OR NEW.access_role IS DISTINCT FROM OLD.access_role OR NEW.invited_by IS DISTINCT FROM OLD.invited_by
      OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
      RAISE EXCEPTION 'You cannot change this invitation';
    END IF;
  ELSIF public.has_role(auth.uid(), 'employer') THEN
    IF OLD.status <> 'pending' OR NEW.status NOT IN ('pending', 'revoked') THEN
      RAISE EXCEPTION 'Accepted invitations cannot be changed';
    END IF;
    IF NEW.token IS DISTINCT FROM OLD.token OR NEW.invited_email IS DISTINCT FROM OLD.invited_email
      OR NEW.invited_by IS DISTINCT FROM OLD.invited_by OR NEW.accepted_by IS DISTINCT FROM OLD.accepted_by
      OR NEW.accepted_at IS DISTINCT FROM OLD.accepted_at OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
      RAISE EXCEPTION 'Only the job title, access role and pending status can be changed';
    END IF;
  ELSE
    RAISE EXCEPTION 'You cannot change this invitation';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;