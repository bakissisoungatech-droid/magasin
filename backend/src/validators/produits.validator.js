// src/validators/produits.validator.js
const { z } = require('zod');

const seuilAlerteCreateSchema = z.preprocess(
  (val) => (val === '' || val === null || val === undefined ? 0 : val),
  z.coerce.number().min(0, 'Le seuil d’alerte doit être positif ou nul.')
);

const seuilAlerteUpdateSchema = z.preprocess(
  (val) => (val === '' ? undefined : val),
  z.coerce.number().min(0, 'Le seuil d’alerte doit être positif ou nul.').optional()
);

const createProduitSchema = z.object({
  nom: z.string().trim().min(1, 'Le nom du produit est requis.').max(200),
  seuil_alerte: seuilAlerteCreateSchema.default(0),
  visible_aux_utilisateurs: z.boolean().optional().default(true),
  actif: z.boolean().optional().default(true),
});

const updateProduitSchema = z
  .object({
    nom: z.string().trim().min(1, 'Le nom du produit ne peut pas être vide.').max(200).optional(),
    seuil_alerte: seuilAlerteUpdateSchema,
    visible_aux_utilisateurs: z.boolean().optional(),
    actif: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.nom !== undefined ||
      data.seuil_alerte !== undefined ||
      data.visible_aux_utilisateurs !== undefined ||
      data.actif !== undefined,
    {
      message: 'Renseignez au moins un champ à mettre à jour.',
    }
  );

const patchVisibiliteSchema = z.object({
  visible_aux_utilisateurs: z.boolean({
    required_error: 'Le champ visible_aux_utilisateurs (booléen) est requis.',
    invalid_type_error: 'visible_aux_utilisateurs doit être un booléen (true ou false).',
  }),
});

module.exports = {
  createProduitSchema,
  updateProduitSchema,
  patchVisibiliteSchema,
};