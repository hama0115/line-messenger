-- Per-date time constraint note (e.g. 夜から / PM / 18時以降)
alter table availability
  add column if not exists time_note text;
