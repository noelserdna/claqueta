#!/bin/bash
# Doble clic en Finder: arranca Claqueta y abre el navegador.
cd "$(dirname "$0")" && exec ./claqueta "$@"
