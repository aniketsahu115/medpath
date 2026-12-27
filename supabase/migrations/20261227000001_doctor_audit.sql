create trigger audit after insert or update or delete on doctors for each row execute function app.audit();
