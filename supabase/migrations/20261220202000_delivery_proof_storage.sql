-- Private evidence storage for delivery POD. Evidence stays inaccessible to anonymous users.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('delivery-proofs','delivery-proofs',false,10485760,ARRAY['image/jpeg','image/png','image/webp','application/pdf'])
ON CONFLICT (id) DO UPDATE SET public=false, file_size_limit=10485760,
  allowed_mime_types=ARRAY['image/jpeg','image/png','image/webp','application/pdf'];

DROP POLICY IF EXISTS "delivery proof files staff read" ON storage.objects;
CREATE POLICY "delivery proof files staff read"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id='delivery-proofs' AND (
    private.has_role((select auth.uid()),'admin'::app_role) OR
    private.has_role((select auth.uid()),'staff'::app_role)
  )
);
DROP POLICY IF EXISTS "delivery proof files staff upload" ON storage.objects;
CREATE POLICY "delivery proof files staff upload"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id='delivery-proofs' AND (
    private.has_role((select auth.uid()),'admin'::app_role) OR
    private.has_role((select auth.uid()),'staff'::app_role)
  )
);
-- Permit cleanup only while the uploaded object is not referenced by a saved POD.
DROP POLICY IF EXISTS "delivery proof files cleanup unlinked" ON storage.objects;
CREATE POLICY "delivery proof files cleanup unlinked"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id='delivery-proofs' AND (
    private.has_role((select auth.uid()),'admin'::app_role) OR
    private.has_role((select auth.uid()),'staff'::app_role)
  ) AND NOT EXISTS (
    SELECT 1 FROM public.delivery_proofs p
    WHERE p.proof_image_url=name OR p.signature_image_url=name
  )
);
REVOKE UPDATE ON storage.objects FROM authenticated;
