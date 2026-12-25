begin;

-- A plain invitation by email, beside the second yes and a circle's: whoever accepts it becomes the sender's friend
-- in Pact. That is written on the sender's Mac alone. Here it is one more kind of the same row: the hash of the
-- mail's code, its hash with the invited address, and the key of the browser that accepted. No address, no list of
-- friends and nothing that opens a job is kept here. Its limits are the ones every invitation has, counted across
-- kinds by pact.invite_send_many: one to ten in a call, thirty seconds between an owner's sends, twenty mails a day
-- for an owner, fifty an hour for everyone together. The functions stay as they are, so the function that is live
-- goes on working: it never sends this kind.
alter table pact.invite drop constraint invite_kind_check;
alter table pact.invite add constraint invite_kind_check check (kind in ('second', 'circle', 'friend'));
alter table pact.invite enable row level security;
alter table pact.invite_sent enable row level security;
revoke all on pact.invite, pact.invite_sent from public, anon, authenticated, service_role;
notify pgrst, 'reload schema';

commit;
