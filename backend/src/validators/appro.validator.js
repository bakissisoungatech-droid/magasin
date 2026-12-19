// src/validators/appro.validator.js
const { z } = require('zod');

const optionalDateSchema = z
  .preprocess(
    (val) => (val === '' ? null : val),
    z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format de date attendu : AAAA-MM-JJ.')
      .nullable()
      .optional()
  );

const optionalPrixVenteSchema = z.preprocess(
  (val) => (val === '' || val === null ? undefined : val),
  z.coerce.number().min(0, 'Le prix de vente doit être positif ou nul.').optional()
);

const repartitionVilleSchema = z.object({
  ville: z.string().trim().min(1, 'La ville est requise.').max(80),
  quantite: z.coerce.number().positive('La quantité doit être supérieure à 0.'),
  prix_vente: optionalPrixVenteSchema,
});

const createApproSchema = z
  .object({
    produit_id: z.preprocess(
      (val) => (val === '' ? null : val),
      z.string().uuid('Identifiant produit invalide.').nullable().optional()
    ),
    nom_produit: z.preprocess(
      (val) => (val === '' ? null : val),
      z.string().trim().min(1).max(200).nullable().optional()
    ),
    seuil_alerte: z.coerce.number().min(0).optional().default(0),

    fournisseur_id: z.preprocess(
      (val) => (val === '' ? null : val),
      z.string().uuid('Identifiant fournisseur invalide.').nullable().optional()
    ),
    reference_bon: z.preprocess(
      (val) => (val === '' ? null : val),
      z.string().trim().max(80).nullable().optional()
    ),
    observation: z.preprocess(
      (val) => (val === '' ? null : val),
      z.string().trim().max(500).nullable().optional()
    ),

    date_fabrication: optionalDateSchema,
    date_peremption: optionalDateSchema,
    prix_achat: z.coerce.number().min(0, 'Le prix d’achat doit être positif ou nul.').default(0),

    repartitions: z
      .array(repartitionVilleSchema)
      .min(1, 'Renseignez au moins une ville et une quantité.'),
  })
  .refine((data) => Boolean(data.produit_id || data.nom_produit), {
    message: 'Sélectionnez un produit existant ou saisissez un nom de produit.',
    path: ['nom_produit'],
  })
  .refine(
    (data) => {
      if (data.date_fabrication && data.date_peremption) {
        return data.date_peremption >= data.date_fabrication;
      }
      return true;
    },
    {
      message: 'La date de péremption doit être postérieure ou égale à la date de fabrication.',
      path: ['date_peremption'],
    }
  );

module.exports = {
  repartitionVilleSchema,
  createApproSchema,
};