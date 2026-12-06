"""Alineación forzada del texto del guion con el audio (wav2vec2 + CTC).

El modelo wav2vec2 da, cada 20 ms, la probabilidad de cada letra. Con Viterbi
se busca el camino más probable que recorre las letras del guion en orden: de
ahí salen el inicio y el fin de cada palabra. No hace falta compilar nada: el
Viterbi está escrito con numpy.

Una «estrella» (None en la secuencia) es un comodín que absorbe cualquier cosa
dicha que no está en el guion (muletillas, palabras de más).
"""

from __future__ import annotations

import json
import logging
import unicodedata

import numpy as np

from .normalizar import quitar_acentos

log = logging.getLogger("claqueta.alinear")
HZ = 16000
PASO = 320  # muestras por fotograma del modelo (20 ms)
NEG = np.float32(-1e30)


def viterbi_ctc(logp: np.ndarray, tokens: list[int], blanco: int) -> list[tuple[int, int]]:
    """Camino CTC más probable. → por cada token, (primer fotograma, último fotograma)."""
    T = logp.shape[0]
    L = len(tokens)
    if L == 0:
        return []
    if T < L:
        raise ValueError(f"audio demasiado corto ({T} fotogramas) para {L} letras")
    ext = np.full(2 * L + 1, blanco, dtype=np.int64)
    ext[1::2] = tokens
    S = len(ext)
    salto = np.zeros(S, dtype=bool)  # ¿se puede saltar el blanco anterior?
    salto[2:] = (ext[2:] != blanco) & (ext[2:] != ext[:-2])
    idx = np.arange(S)
    puntos = np.full(S, NEG, dtype=np.float32)
    puntos[0] = logp[0, ext[0]]
    puntos[1] = logp[0, ext[1]]
    atras = np.zeros((T, S), dtype=np.int8)
    cand = np.empty((3, S), dtype=np.float32)
    for t in range(1, T):
        cand[0] = puntos
        cand[1, 0] = NEG
        cand[1, 1:] = puntos[:-1]
        cand[2, :2] = NEG
        cand[2, 2:] = puntos[:-2]
        cand[2, ~salto] = NEG
        k = cand.argmax(axis=0)
        atras[t] = k
        puntos = cand[k, idx] + logp[t, ext]
    s = S - 1 if puntos[S - 1] >= puntos[S - 2] else S - 2
    if puntos[s] <= NEG / 2:
        raise ValueError("no hay camino de alineación")
    primero = np.full(S, -1, dtype=np.int64)
    ultimo = np.full(S, -1, dtype=np.int64)
    for t in range(T - 1, -1, -1):
        if ultimo[s] < 0:
            ultimo[s] = t
        primero[s] = t
        s -= int(atras[t, s])
    return [(int(primero[2 * i + 1]), int(ultimo[2 * i + 1])) for i in range(L)]


class Alineador:
    def __init__(self, cfg: dict, hilos: int = 6):
        import torch
        from huggingface_hub import hf_hub_download
        from transformers import Wav2Vec2ForCTC

        self.cfg = cfg
        self.nombre = f"wav2vec2-ctc {cfg['modelo']}"
        log.info("Cargando alineador %s…", self.nombre)
        torch.set_num_threads(hilos)
        self.torch = torch
        from transformers.utils import logging as tlog

        tlog.set_verbosity_error()
        tlog.disable_progress_bar()
        # Si ya está descargado no se toca la red (use_safetensors=False evita además que
        # transformers consulte el Hub cuando el modelo solo trae pytorch_model.bin).
        intentos = ({"local_files_only": True, "use_safetensors": False}, {"local_files_only": True}, {})
        for n, extra in enumerate(intentos):
            try:
                if not extra:
                    log.info("Descargando el modelo del alineador (solo la primera vez)…")
                self.modelo = Wav2Vec2ForCTC.from_pretrained(cfg["modelo"], **extra)
                ruta_vocab = hf_hub_download(cfg["modelo"], "vocab.json", local_files_only=bool(extra))
                break
            except Exception:  # noqa: BLE001
                if n == len(intentos) - 1:
                    raise
        self.dispositivo = cfg.get("dispositivo", "cpu")
        self.modelo.eval().to(self.dispositivo)
        if self.dispositivo != "cpu":
            self.nombre += f" ({self.dispositivo})"
        with open(ruta_vocab, encoding="utf-8") as f:
            self.vocab: dict[str, int] = json.load(f)
        self.blanco = self.vocab.get("<pad>", self.vocab.get("<blank>", 0))
        self.separador = self.vocab.get("|")
        self.mayusculas = "a" not in self.vocab and "A" in self.vocab
        especiales = {i for k, i in self.vocab.items() if k.startswith("<") or k == "|"}
        self._letras = np.array([i for i in sorted(self.vocab.values()) if i not in especiales and i != self.blanco])
        self.estrella = max(self.vocab.values()) + 1  # columna extra: «cualquier letra»

    # --- modelo acústico ---------------------------------------------------
    def emisiones(self, audio: np.ndarray) -> np.ndarray:
        """log-probabilidades [fotogramas, vocabulario+1]; la última columna es la estrella."""
        torch = self.torch
        trozo = int(self.cfg.get("trozo_s", 30) * HZ / PASO)
        ctx = int(self.cfg.get("contexto_s", 2) * HZ / PASO)
        total = max(1, len(audio) // PASO)
        partes = []
        for f0 in range(0, total, trozo):
            f1 = min(f0 + trozo, total)
            a = max(0, f0 - ctx)
            b = min(total, f1 + ctx)
            x = audio[a * PASO : min(len(audio), b * PASO + 80)].astype(np.float32)
            if len(x) < 400:
                x = np.pad(x, (0, 400 - len(x)))
            x = (x - x.mean()) / np.sqrt(x.var() + 1e-7)
            with torch.inference_mode():
                logits = self.modelo(torch.from_numpy(x)[None].to(self.dispositivo)).logits[0]
                lp = torch.log_softmax(logits.float(), dim=-1).cpu().numpy()
            lp = lp[f0 - a :][: f1 - f0]
            partes.append(lp)
        logp = np.concatenate(partes, axis=0).astype(np.float32)
        estrella = logp[:, self._letras].max(axis=1, keepdims=True)
        return np.concatenate([logp, estrella], axis=1)

    # --- texto ---------------------------------------------------------------
    def _letras_de(self, palabra: str) -> list[int]:
        ids = []
        for ch in palabra.upper() if self.mayusculas else palabra:
            for c in (ch, quitar_acentos(ch), "".join(x for x in unicodedata.normalize("NFD", ch) if unicodedata.category(x) != "Mn")):
                if c in self.vocab:
                    ids.append(self.vocab[c])
                    break
        return ids

    # --- alineación ------------------------------------------------------------
    def alinear(self, logp: np.ndarray, palabras: list[str | None], duracion: float) -> list[tuple[float, float]]:
        """Sitúa cada palabra (None = estrella) en el audio. → [(inicio, fin)] en segundos."""
        if not palabras:
            return []
        tokens: list[int] = []
        tramos: list[tuple[int, int]] = []  # posiciones de token de cada palabra
        for n, palabra in enumerate(palabras):
            if n and self.separador is not None:
                tokens.append(self.separador)
            ids = self._letras_de(palabra) if palabra else []
            if not ids:
                ids = [self.estrella]
            tramos.append((len(tokens), len(tokens) + len(ids) - 1))
            tokens.extend(ids)
        marcos = viterbi_ctc(logp, tokens, self.blanco)
        dt = duracion / logp.shape[0]
        return [(round(marcos[a][0] * dt, 3), round(min(duracion, (marcos[b][1] + 1) * dt), 3)) for a, b in tramos]
