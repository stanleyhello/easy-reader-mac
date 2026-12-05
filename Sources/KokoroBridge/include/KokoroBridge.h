#ifndef LOCAL_READER_KOKORO_BRIDGE_H
#define LOCAL_READER_KOKORO_BRIDGE_H

#include <stdbool.h>
#include <stdint.h>

typedef struct SherpaOnnxOfflineTts LRKokoro;

typedef struct {
    const float *samples;
    int32_t sample_count;
    int32_t sample_rate;
    const void *storage;
} LRKokoroAudio;

const LRKokoro *lr_kokoro_load(const char *folder);
void lr_kokoro_unload(const LRKokoro *engine);
bool lr_kokoro_render(const LRKokoro *engine, const char *text, int32_t voice, LRKokoroAudio *audio);
void lr_kokoro_release_audio(LRKokoroAudio *audio);

#endif
