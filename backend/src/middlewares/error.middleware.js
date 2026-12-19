// src/middlewares/error.middleware.js
function errorMiddleware(err, req, res, next) {
  if (!err) {
    return next();
  }

  if (res.headersSent) {
    return next(err);
  }

  // 1. Erreurs de validation Zod
  if (err.name === 'ZodError' && Array.isArray(err.issues)) {
    return res.status(400).json({
      message: 'Données invalides.',
      erreurs: err.issues.map((issue) => ({
        champ: Array.isArray(issue.path) ? issue.path.join('.') : '',
        message: issue.message,
      })),
    });
  }

  // 2. Erreur HTTP personnalisée avec statusCode
  if (err.statusCode) {
    return res.status(err.statusCode).json({
      message: err.message || 'Erreur de requête.',
    });
  }

  // 3. Erreurs PostgreSQL (code SQLSTATE)
  if (err.code) {
    switch (err.code) {
      case '22P02':
        return res.status(400).json({
          message: 'Format d’identifiant ou de donnée invalide.',
        });
      case '23502':
        return res.status(400).json({
          message: 'Un champ obligatoire est manquant.',
        });
      case '23505':
        return res.status(409).json({
          message: 'Un enregistrement avec cette valeur existe déjà.',
        });
      case '23503':
        return res.status(400).json({
          message: 'Référence invalide : élément lié inexistant.',
        });
      case '23514':
        return res.status(400).json({
          message: 'Une règle de validation de la base de données n’a pas été respectée.',
        });
      case '40001':
      case '40P01':
        return res.status(409).json({
          message: 'Conflit d’accès concurrent sur les données. Veuillez réessayer.',
        });
      case 'P0001':
        // Messages levés explicitement par RAISE EXCEPTION (ex. stock insuffisant)
        return res.status(400).json({
          message: err.message || 'Opération refusée par la base de données.',
        });
      default:
        break;
    }
  }

  console.error('Erreur serveur non gérée :', err);

  return res.status(500).json({
    message:
      process.env.NODE_ENV === 'production'
        ? 'Une erreur interne est survenue sur le serveur.'
        : err.message || 'Erreur interne du serveur.',
  });
}

module.exports = errorMiddleware;