// src/validators/ventes.validator.js
const { z } = require('zod');

const quantiteVendueSchema = z.preprocess(
  (val) => (val === '' ? undefined : val),
  z.coerce
    .number({
      required_error: 'La quantité vendue est requise.',
      invalid_type_error: 'La quantité vendue doit être un nombre.',
    })
    .positive('La quantité vendue doit être supérieure à 0.')
);

const remiseSchema = z.preprocess(
  (val) => (val === '' || val === null || val === undefined ? 0 : val),
  z.coerce
    .number({
      invalid_type_error: 'La remise doit être un nombre.',
    })
    .min(0, 'La remise doit être positive ou nulle.')
);

const modePaiementSchema = z.preprocess(
  (val) => {
    if (val === '' || val === undefined || val === null) return 'ESPECES';
    return String(val).trim().toUpperCase();
  },
  z.enum(['ESPECES', 'MOBILE_MONEY', 'CARTE', 'CREDIT', 'MIXTE'], {
    errorMap: () => ({ message: 'Mode de paiement invalide.' }),
  })
);

const ligneVenteInputSchema = z.object({
  produit_id: z.string().trim().uuid('Identifiant produit invalide.'),
  quantite: quantiteVendueSchema,
});

const createVenteSchema = z.object({
  ville: z.preprocess(
    (val) => (val === '' ? undefined : val),
    z.string().trim().min(1).max(80).optional()
  ), // Utilisée si PROPRIO/ADMIN, forcée à req.user.ville pour VENDEUR
  numero_ticket: z.preprocess(
    (val) => (val === '' ? undefined : val),
    z.string().trim().min(1).max(80).optional()
  ),
  mode_paiement: modePaiementSchema.optional().default('ESPECES'),
  remise: remiseSchema.optional().default(0),
  lignes: z
    .array(ligneVenteInputSchema)
    .min(1, 'Ajoutez au moins un produit à la vente.'),
});

module.exports = {
  ligneVenteInputSchema,
  createVenteSchema,
};