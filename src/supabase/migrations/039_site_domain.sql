-- CIRCArt 039 — the preview becomes the public site on its own domain (Admin, 30 Nov; task 65).
--
-- The app's Content-Security-Policy only allows pictures from its own address
-- (img-src 'self'), so every stored link to the old github.io address must move to
-- the new domain. Admin approved rewriting these rows (30 Nov). Changed:
--   · cards.image_url (base deck, packs, stories, auction and weekly cards)
--   · private.settings 'site' and 'vapid_subject' (push sender details)
-- Not changed on purpose: feedback.context (it records the page a player was on).

update public.cards
   set image_url = replace(image_url, 'https://nambatu.github.io/circart-preview', 'https://circart.langschwerts.de')
 where image_url like 'https://nambatu.github.io/circart-preview%';

do $$ begin
  if to_regclass('private.settings') is not null then
    update private.settings
       set value = replace(value, 'https://nambatu.github.io/circart-preview', 'https://circart.langschwerts.de')
     where key in ('site', 'vapid_subject') and value like 'https://nambatu.github.io/circart-preview%';
  end if;
end $$;
