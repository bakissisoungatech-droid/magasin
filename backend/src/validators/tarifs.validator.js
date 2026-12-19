// src/validators/tarifs.validator.js
const { z } = require('zod');

const prixVenteSchema = z.preprocess(
  (val) => (val === '' ? undefined : val),
  z.coerce
    .number({
      required_error: 'Le prix de vente est requis.',
      invalid_type_error: 'Le prix de vente doit être un nombre.',
    })
    .min(0, 'Le prix de vente doit être positif ou nul.')
);

const tarifVilleItemSchema = z.object({
  ville: z.string().trim().min(1, 'La ville est requise.').max(80),
  prix_vente: prixVenteSchema,
});

const upsertTarifsMultiVillesSchema = z
  .object({
    produit_id: z.string().trim().uuid('Identifiant produit invalide.'),
    tarifs: z
      .array(tarifVilleItemSchema)
      .min(1, 'Ajoutez au moins une ville et son prix de vente.'),
  })
  .refine(
    (data) => {
      const seen = new Set();
      for (const item of data.tarifs) {
        const key = item.ville.trim().toLowerCase();
        if (seen.has(key)) {
          return false;
        }
        seen.add(key);
      }
      return true;
    },
    {
      message: 'Chaque ville ne doit apparaître qu’une seule fois dans la liste des tarifs.',
      path: ['tarifs'],
    }
  );

module.exports = {
  tarifVilleItemSchema,
  upsertTarifsMultiVillesSchema,
};