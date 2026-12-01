# Instrucciones para Claude

Todo el contexto del proyecto y las reglas de trabajo están en **[AGENTS.md](AGENTS.md)**. Léelo entero antes de hacer cualquier cambio en el repositorio, y el **[README.md](README.md)** para el resumen general.

## Lo primero: la rama

Cada integrante trabaja en **su propia rama** y nunca directamente en `main`:

- **Manuel Sánchez Cabrerizo → rama `manuel`**
- **Arturo Domenech Castellanos → rama `arturo`**

Antes de editar nada, comprueba con qué integrante trabajas (`git config user.name`, o pregúntale) y en qué rama estás (`git branch --show-current`). Si no es su rama, cámbiate (`git switch manuel` o `git switch arturo`) y avísale. Haz push solo a esa rama; los cambios llegan a `main` por *pull request*.
