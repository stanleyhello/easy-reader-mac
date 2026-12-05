#include "KokoroBridge.h"
#include <sherpa-onnx/c-api/c-api.h>
#include <limits.h>
#include <stdio.h>

static bool model_path(char *path, const char *folder, const char *name) {
    int length = snprintf(path, PATH_MAX, "%s/%s", folder, name);
    return length >= 0 && length < PATH_MAX;
}

const LRKokoro *lr_kokoro_load(const char *folder) {
    char model[PATH_MAX], voices[PATH_MAX], tokens[PATH_MAX], phonemes[PATH_MAX];
    char lexicons[2 * PATH_MAX + 1];
    int length = snprintf(lexicons, sizeof(lexicons), "%s/lexicon-us-en.txt,%s/lexicon-zh.txt", folder, folder);
    if (length < 0 || (size_t)length >= sizeof(lexicons) ||
        !model_path(model, folder, "model.onnx") || !model_path(voices, folder, "voices.bin") ||
        !model_path(tokens, folder, "tokens.txt") || !model_path(phonemes, folder, "espeak-ng-data")) {
        return NULL;
    }

    SherpaOnnxOfflineTtsConfig config = {0};
    config.model.kokoro.model = model;
    config.model.kokoro.voices = voices;
    config.model.kokoro.tokens = tokens;
    config.model.kokoro.data_dir = phonemes;
    config.model.kokoro.lexicon = lexicons;
    config.model.kokoro.length_scale = 1.0f;
    config.model.num_threads = 4;
    config.model.provider = "cpu";
    config.max_num_sentences = 1;
    config.silence_scale = 0.2f;
    return SherpaOnnxCreateOfflineTts(&config);
}

void lr_kokoro_unload(const LRKokoro *engine) {
    SherpaOnnxDestroyOfflineTts(engine);
}

bool lr_kokoro_render(const LRKokoro *engine, const char *text, int32_t voice, LRKokoroAudio *audio) {
    const SherpaOnnxGenerationConfig config = { .silence_scale = 0.2f, .speed = 1.0f, .sid = voice };
    const SherpaOnnxGeneratedAudio *result = SherpaOnnxOfflineTtsGenerateWithConfig(engine, text, &config, NULL, NULL);
    if (!result) {
        return false;
    }
    if (!result->samples || result->n <= 0 || result->sample_rate <= 0) {
        SherpaOnnxDestroyOfflineTtsGeneratedAudio(result);
        return false;
    }
    *audio = (LRKokoroAudio){ result->samples, result->n, result->sample_rate, result };
    return true;
}

void lr_kokoro_release_audio(LRKokoroAudio *audio) {
    SherpaOnnxDestroyOfflineTtsGeneratedAudio(audio->storage);
    *audio = (LRKokoroAudio){0};
}
