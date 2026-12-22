#!/usr/bin/env bash
# Control de filtraciones de un repo público de Vigía Legal.
# Imprime solo «archivo:línea · tipo», nunca el texto encontrado: los logs de un repo público son públicos.
# La lista de nombres a cuidar llega por la variable VIGIA_DENYLIST (secreto de GitHub Actions), una entrada por línea.
set -uo pipefail

archivos() { git ls-files -z | grep -zv -E '(^|/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|uv\.lock|poetry\.lock)$'; }
hallazgos=0
reportar() { # $1 = tipo; stdin = salida de grep -n
  while IFS= read -r linea; do
    echo "::error::$(cut -d: -f1,2 <<<"$linea") · $1"
    hallazgos=$((hallazgos + 1))
  done
}

# 1. Nombres de cuentas (solo si el secreto está disponible; en PR de forks no llega).
if [ -n "${VIGIA_DENYLIST:-}" ]; then
  lista=$(mktemp); printf '%s\n' "$VIGIA_DENYLIST" | sed '/^[[:space:]]*$/d' > "$lista"
  reportar "nombre de una cuenta" < <(archivos | xargs -0 grep -HIniwF -f "$lista" 2>/dev/null)
  rm -f "$lista"
else
  echo "::warning::VIGIA_DENYLIST no está disponible: se salta el chequeo de nombres de cuentas."
fi

# 2. Correos que no son de ejemplo.
reportar "correo que no es de ejemplo" < <(archivos | xargs -0 grep -HInoE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' 2>/dev/null \
  | grep -viE ':[^:]*@(ejemplo\.mx|example\.com)$|:(contacto|soporte)@vigialegal\.mx$|:noreply@(anthropic\.com|github\.com)$|:[^:]*@users\.noreply\.github\.com$')

# 3. Hosts de instancias (solo www y app son públicos).
reportar "host de una instancia" < <(archivos | xargs -0 grep -HInoiE '\b[a-z0-9-]+\.vigialegal\.mx\b' 2>/dev/null \
  | grep -viE ':(www|app)\.vigialegal\.mx$')

# 4. RFC y CURP que no son genéricos del SAT.
reportar "RFC o CURP que no es genérico" < <(archivos | xargs -0 grep -HInoE '\b([A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}|[A-Z]{4}[0-9]{6}[HM][A-Z]{5}[A-Z0-9][0-9])\b' 2>/dev/null \
  | grep -vE ':([A-Z])\1\1([0-9]{2})\2\2([A-Z0-9])\3\3$|:(XAXX010101000|XEXX010101000)$')
# (Genéricos: tres letras iguales, fecha 010101 o 020202 y tres caracteres iguales, p. ej. AAA010101AAA; y los del SAT para público en general y extranjeros.)

# 5. Llaves de API.
reportar "algo con forma de llave de API" < <(archivos | xargs -0 grep -HInoE 'vgl_(live|test)_[A-Za-z0-9]{16,}' 2>/dev/null)

if [ "$hallazgos" -gt 0 ]; then echo "Control de filtraciones: $hallazgos hallazgo(s)."; exit 1; fi
echo "Control de filtraciones: sin hallazgos."
