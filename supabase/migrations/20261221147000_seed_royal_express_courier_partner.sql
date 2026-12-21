INSERT INTO public.delivery_couriers(name,is_active,notes)
SELECT 'Royal Express',true,'Manual courier integration. Tracking updates, COD statements and remittances are entered/imported by staff; no live API connection is configured.'
WHERE NOT EXISTS (SELECT 1 FROM public.delivery_couriers WHERE lower(btrim(name))='royal express');
