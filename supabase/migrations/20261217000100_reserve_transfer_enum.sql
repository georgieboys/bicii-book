-- D278: money moved into the services reserve's own account, in its own
-- migration so 20261217000200_my_service_pay_reserve_transfer can use it
-- (Postgres requires an added enum value to commit before it is used).
alter type public.payout_kind add value if not exists 'reserve_transfer';
