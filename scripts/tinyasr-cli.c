#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "tinyasr.h"

/*
 * Minimal CLI wrapper for Telegram TinyASR (en-fa.tzf single-model setup).
 *
 * Usage:
 *   tinyasr-cli <model.tzf> <audio.f32le> [lang] [beam] [vad.onnx]
 *
 * Input audio must be raw 16 kHz mono float32 little-endian PCM in [-1.0, 1.0],
 * produced via:
 *   ffmpeg -y -i input -vn -ar 16000 -ac 1 -f f32le output.pcm
 *
 * Output:
 *   One UTF-8 JSON line per chunk returned by tinyasr_file_next() on stdout.
 *   Diagnostic errors are written to stderr.
 */

#define CHUNK_SAMPLES 16000 /* 1 second @ 16 kHz */

static void drain_results(tinyasr_file *f) {
    const char *json;
    while ((json = tinyasr_file_next(f)) != NULL) {
        if (json[0] != '\0') {
            fputs(json, stdout);
            fputc('\n', stdout);
        }
    }
}

static int parse_threads(void) {
    const char *env = getenv("TINYASR_THREADS");
    if (!env || env[0] == '\0') return 2;
    int val = atoi(env);
    if (val < 1) return 1;
    if (val > 8) return 8;
    return val;
}

int main(int argc, char **argv) {
    if (argc < 3) {
        fprintf(stderr, "Usage: %s <model.tzf> <audio.f32le> [lang=fa] [beam=0] [vad.onnx]\n", argv[0]);
        return 2;
    }

    const char *model_path = argv[1];
    const char *pcm_path = argv[2];
    const char *lang = (argc >= 4 && argv[3][0] != '\0') ? argv[3] : "fa";
    int beam = (argc >= 5 && argv[4][0] != '\0') ? atoi(argv[4]) : 0;
    const char *vad_path = (argc >= 6 && argv[5][0] != '\0') ? argv[5] : NULL;

    /* TinyASR strictly requires exactly one language code per session */
    if (strcmp(lang, "fa") != 0 && strcmp(lang, "en") != 0) {
        fprintf(stderr, "Unsupported language code '%s' (expected 'fa' or 'en').\n", lang);
        return 2;
    }
    if (beam < 0) beam = 0;

    FILE *fp = fopen(pcm_path, "rb");
    if (!fp) {
        fprintf(stderr, "Failed to open PCM file: %s\n", pcm_path);
        return 1;
    }

    char err[512];
    memset(err, 0, sizeof(err));

    tinyasr_models *models = tinyasr_load_file(model_path, vad_path, err, sizeof(err));
    if (!models) {
        fprintf(stderr, "tinyasr_load_file failed: %s\n", err[0] ? err : "unknown error");
        fclose(fp);
        return 1;
    }

    tinyasr_set_threads(models, parse_threads());

    memset(err, 0, sizeof(err));
    tinyasr_file *session = tinyasr_file_new(models, lang, beam, err, sizeof(err));
    if (!session) {
        fprintf(stderr, "tinyasr_file_new failed: %s\n", err[0] ? err : "unknown error");
        tinyasr_free(models);
        fclose(fp);
        return 1;
    }

    float *buf = (float *)malloc(CHUNK_SAMPLES * sizeof(float));
    if (!buf) {
        fprintf(stderr, "Out of memory allocating PCM buffer.\n");
        tinyasr_file_free(session);
        tinyasr_free(models);
        fclose(fp);
        return 1;
    }

    size_t n;
    while ((n = fread(buf, sizeof(float), CHUNK_SAMPLES, fp)) > 0) {
        tinyasr_file_push(session, buf, n);
        drain_results(session);
    }

    if (ferror(fp)) {
        fprintf(stderr, "Error reading PCM file: %s\n", pcm_path);
        free(buf);
        tinyasr_file_free(session);
        tinyasr_free(models);
        fclose(fp);
        return 1;
    }

    tinyasr_file_finish(session);
    drain_results(session);
    fflush(stdout);

    free(buf);
    tinyasr_file_free(session);
    tinyasr_free(models);
    fclose(fp);
    return 0;
}
