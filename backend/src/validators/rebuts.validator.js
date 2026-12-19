// src/validators/rebuts.validator.js
const { z } = require('zod');

const quantiteRebuteeSchema = z.preprocess(
  (val) => (val === '' ? undefined : val),
  z.coerce
    .number({
      required_error: 'La quantité à mettre au rebut est requise.',
      invalid_type_error: 'La quantité à mettre au rebut doit être un nombre.',
    })
    .positive('La quantité à mettre au rebut doit être supérieure à 0.')
);

const motifRebutSchema = z.preprocess(
  (val) => {
    if (val === '' || val === undefined || val === null) return 'PERIME';
    return String(val).trim().toUpperCase();
  },
  z.enum(['PERIME', 'CASSE', 'DETERIORE', 'AUTRE'], {
    errorMap: () => ({ message: 'Motif de rebut invalide.' }),
  })
);

const commentaireRebutSchema = z.preprocess(
  (val) => (val === '' ? null : val),
  z.string().trim().max(500, 'Le commentaire ne doit pas dépasser 500 caractères.').nullable().optional()
);

const createRebutSchema = z.object({
  lot_id: z.string().trim().uuid('Identifiant de lot invalide.'),
  quantite_rebutee: quantiteRebuteeSchema,
  motif: motifRebutSchema.optional().default('PERIME'),
  commentaire: commentaireRebutSchema,
});

module.exports = {
  createRebutSchema,
};