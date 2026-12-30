/*
 * Minimal CLI wrapper around Telegram TinyASR (dkaraush/tinyasr) C API.
 * Expects uncompressed .tzf model, uncompressed silero_vad.onnx, and
 * 16 kHz mono float32 little-endian PCM input (produced by ffmpeg).
 *
 * Emits one JSON array per line (NDJSON) from tinyasr_file_next() on stdout.
 */
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include "tinyasr.h"

static void usage(const char *prog) {
    fprintf(stderr,
        "Usage: %s --model <en-fa.tzf> --vad <silero_vad.onnx> --pcm <audio_16k_f32.pcm> [--lang fa] [--beam 4]\n"
        "       %s --check\n",
        prog, prog
    );
}

static void drain_segments(tinyasr_file *f) {
    const char *seg;
    while ((seg = tinyasr_file_next(f)) != NULL) {
        if (seg[0] != '\0') {
            fprintf(stdout, "%s\n", seg);
            fflush(stdout);
        }
    }
}

int main(int argc, char **argv) {
    const char *model_path = NULL;
    const char *vad_path = NULL;
    const char *pcm_path = NULL;
    const char *lang = "fa";
    unsigned int beam = 4;

    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "--check") == 0) {
            fprintf(stdout, "{\"ok\":true,\"engine\":\"tinyasr\"}\n");
            return 0;
        } else if (strcmp(argv[i], "--model") == 0 && i + 1 < argc) {
            model_path = argv[++i];
        } else if (strcmp(argv[i], "--vad") == 0 && i + 1 < argc) {
            vad_path = argv[++i];
        } else if (strcmp(argv[i], "--pcm") == 0 && i + 1 < argc) {
            pcm_path = argv[++i];
        } else if (strcmp(argv[i], "--lang") == 0 && i + 1 < argc) {
            lang = argv[++i];
        } else if (strcmp(argv[i], "--beam") == 0 && i + 1 < argc) {
            int parsed = atoi(argv[++i]);
            beam = parsed > 0 ? (unsigned int)parsed : 4;
        } else {
            usage(argv[0]);
            return 2;
        }
    }

    if (!model_path || !vad_path || !pcm_path) {
        usage(argv[0]);
        return 2;
    }

    if (beam > 8) beam = 8;

    FILE *fp = fopen(pcm_path, "rb");
    if (!fp) {
        fprintf(stderr, "Failed to open PCM file: %s\n", pcm_path);
        return 3;
    }

    char err[512];
    err[0] = '\0';

    tinyasr_models *models = tinyasr_load_file(model_path, vad_path, err, sizeof(err));
    if (!models) {
        fprintf(stderr, "Failed to load TinyASR models: %s\n", err[0] ? err : "unknown error");
        fclose(fp);
        return 4;
    }

    err[0] = '\0';
    tinyasr_file *file_ctx = tinyasr_file_new(models, lang, beam, err, sizeof(err));
    if (!file_ctx) {
        fprintf(stderr, "Failed to create TinyASR file session (lang=%s): %s\n", lang, err[0] ? err : "unknown error");
        tinyasr_free(models);
        fclose(fp);
        return 5;
    }

    /* Stream 1-second chunks of 16 kHz mono float32 samples */
    const size_t chunk_samples = 16000;
    float *buf = (float *)malloc(chunk_samples * sizeof(float));
    if (!buf) {
        fprintf(stderr, "Out of memory allocating PCM buffer\n");
        tinyasr_file_free(file_ctx);
        tinyasr_free(models);
        fclose(fp);
        return 6;
    }

    size_t read_count;
    while ((read_count = fread(buf, sizeof(float), chunk_samples, fp)) > 0) {
        tinyasr_file_push(file_ctx, buf, read_count);
        drain_segments(file_ctx);
    }

    tinyasr_file_finish(file_ctx);
    drain_segments(file_ctx);

    free(buf);
    fclose(fp);
    tinyasr_file_free(file_ctx);
    tinyasr_free(models);
    return 0;
}
