BEGIN;

ALTER TABLE public.chatbot_settings
  ADD COLUMN display_name varchar(40) NOT NULL DEFAULT 'FitPod Assistant'
    CONSTRAINT chatbot_settings_display_name_plain_text
    CHECK (length(btrim(display_name)) BETWEEN 1 AND 40 AND display_name !~ '[<>[:cntrl:]]'),
  ADD COLUMN launcher_text varchar(24) NOT NULL DEFAULT 'Ask FitPod'
    CONSTRAINT chatbot_settings_launcher_text_plain_text
    CHECK (length(btrim(launcher_text)) BETWEEN 1 AND 24 AND launcher_text !~ '[<>[:cntrl:]]'),
  ADD COLUMN subtitle varchar(80) NOT NULL DEFAULT 'Your Virtual Assistant'
    CONSTRAINT chatbot_settings_subtitle_plain_text
    CHECK (length(btrim(subtitle)) BETWEEN 1 AND 80 AND subtitle !~ '[<>[:cntrl:]]');

COMMIT;
