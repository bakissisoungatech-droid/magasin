// src/validators/auth.validator.js
const { z } = require('zod');

const optionalStructureIdSchema = z.preprocess(
  (val) => {
    if (val === '' || val === undefined || val === null) return null;
    if (typeof val === 'number') return String(val);
    return val;
  },
  z
    .string()
    .trim()
    .min(1, 'Identifiant de structure invalide.')
    .max(100)
    .nullable()
    .optional()
);

const loginStructureSchema = z.object({
  nom: z.string().trim().min(1, 'Le nom de la structure est requis.').max(200),
  mdp: z.string().min(1, 'Le mot de passe de la structure est requis.'),
});

const loginUserSchema = z.object({
  nom: z.string().trim().min(1, 'Le nom de l’utilisateur est requis.').max(150),
  mot_de_passe: z.string().min(1, 'Le mot de passe est requis.'),
  structure_id: optionalStructureIdSchema,
});

module.exports = {
  loginStructureSchema,
  loginUserSchema,
};