-- Preview database only: the monthly challenge reminder (041) — every hour, queue one
-- "3 days left, you're #5" push in the last 3 days of the month (17:00 local time).
select cron.schedule('circart-run-reminder', '7 * * * *', 'select public.queue_run_reminders()');
