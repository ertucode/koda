// Native directory listing for macOS using getattrlistbulk(2).
//
// This intentionally returns flat arrays instead of JS objects: building 10k
// objects through N-API is slower than building them in JS, and flat arrays are
// also a much cheaper IPC payload.
#include <node_api.h>

#ifdef __APPLE__
#include <sys/attr.h>
#include <sys/vnode.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <math.h>

#define ATTR_BUFFER_SIZE (256 * 1024)

typedef struct {
  char *names;
  size_t names_len;
  size_t names_cap;
  uint32_t *offsets; // count + 1
  uint8_t *types;    // 1 = directory, 0 = file
  double *sizes;     // -1 for directories
  double *mtimes;    // epoch milliseconds
  uint32_t *modes;   // permission bits
  size_t count;
  size_t cap;
  int incomplete;    // set when a fallback to fs.stat is required
} listing_t;

static int reserve(listing_t *l, size_t extra_names) {
  if (l->count == l->cap) {
    size_t ncap = l->cap ? l->cap * 2 : 1024;
    uint32_t *offsets = realloc(l->offsets, (ncap + 1) * sizeof(uint32_t));
    uint8_t *types = realloc(l->types, ncap * sizeof(uint8_t));
    double *sizes = realloc(l->sizes, ncap * sizeof(double));
    double *mtimes = realloc(l->mtimes, ncap * sizeof(double));
    uint32_t *modes = realloc(l->modes, ncap * sizeof(uint32_t));
    if (!offsets || !types || !sizes || !mtimes || !modes) return -1;
    l->offsets = offsets;
    l->types = types;
    l->sizes = sizes;
    l->mtimes = mtimes;
    l->modes = modes;
    l->cap = ncap;
  }

  if (l->names_len + extra_names > l->names_cap) {
    size_t ncap = l->names_cap ? l->names_cap * 2 : 64 * 1024;
    while (ncap < l->names_len + extra_names) ncap *= 2;
    char *names = realloc(l->names, ncap);
    if (!names) return -1;
    l->names = names;
    l->names_cap = ncap;
  }

  return 0;
}

static void listing_free(listing_t *l) {
  free(l->names);
  free(l->offsets);
  free(l->types);
  free(l->sizes);
  free(l->mtimes);
  free(l->modes);
  memset(l, 0, sizeof(*l));
}

static int scan_directory(const char *path, listing_t *l) {
  memset(l, 0, sizeof(*l));
  if (reserve(l, 0) != 0) return -1;
  l->offsets[0] = 0;

  int fd = open(path, O_RDONLY | O_DIRECTORY);
  if (fd < 0) return -1;

  struct attrlist attr_list;
  memset(&attr_list, 0, sizeof(attr_list));
  attr_list.bitmapcount = ATTR_BIT_MAP_COUNT;
  attr_list.commonattr = ATTR_CMN_RETURNED_ATTRS | ATTR_CMN_ERROR | ATTR_CMN_NAME |
                         ATTR_CMN_OBJTYPE | ATTR_CMN_MODTIME | ATTR_CMN_ACCESSMASK;
  attr_list.fileattr = ATTR_FILE_DATALENGTH;

  char *buffer = malloc(ATTR_BUFFER_SIZE);
  if (!buffer) {
    close(fd);
    return -1;
  }

  for (;;) {
    int entries = getattrlistbulk(fd, &attr_list, buffer, ATTR_BUFFER_SIZE, 0);
    if (entries < 0) {
      free(buffer);
      close(fd);
      return -1;
    }
    if (entries == 0) break;

    char *entry = buffer;
    for (int i = 0; i < entries; i++) {
      uint32_t length;
      memcpy(&length, entry, sizeof(length));
      char *field = entry + sizeof(length);

      attribute_set_t returned;
      memcpy(&returned, field, sizeof(returned));
      field += sizeof(returned);

      uint32_t error = 0;
      if (returned.commonattr & ATTR_CMN_ERROR) {
        memcpy(&error, field, sizeof(error));
        field += sizeof(error);
      }

      if (!(returned.commonattr & ATTR_CMN_NAME) ||
          !(returned.commonattr & ATTR_CMN_OBJTYPE) ||
          !(returned.commonattr & ATTR_CMN_MODTIME) ||
          !(returned.commonattr & ATTR_CMN_ACCESSMASK)) {
        l->incomplete = 1;
        entry += length;
        continue;
      }

      attrreference_t name_ref;
      char *name_field = field;
      memcpy(&name_ref, field, sizeof(name_ref));
      field += sizeof(name_ref);

      fsobj_type_t type;
      memcpy(&type, field, sizeof(type));
      field += sizeof(type);

      struct timespec modtime;
      memcpy(&modtime, field, sizeof(modtime));
      field += sizeof(modtime);

      uint32_t access_mask;
      memcpy(&access_mask, field, sizeof(access_mask));
      field += sizeof(access_mask);

      off_t data_length = 0;
      int has_size = (returned.fileattr & ATTR_FILE_DATALENGTH) != 0;
      if (has_size) {
        memcpy(&data_length, field, sizeof(data_length));
        field += sizeof(data_length);
      }

      if (error) {
        l->incomplete = 1;
        entry += length;
        continue;
      }

      const char *name = name_field + name_ref.attr_dataoffset;
      size_t name_len = strnlen(name, name_ref.attr_length);
      if (reserve(l, name_len + 1) != 0) {
        free(buffer);
        close(fd);
        return -1;
      }

      size_t index = l->count;
      memcpy(l->names + l->names_len, name, name_len);
      l->names[l->names_len + name_len] = '\0';
      l->names_len += name_len + 1;
      l->offsets[index] = (uint32_t)(l->names_len - name_len - 1);
      l->offsets[index + 1] = (uint32_t)l->names_len;
      l->types[index] = (type == VDIR) ? 1 : 0;
      l->sizes[index] = (type == VDIR || !has_size) ? -1.0 : (double)data_length;
      // Node's Date rounds fractional milliseconds to the nearest millisecond.
      l->mtimes[index] = (double)((long long)modtime.tv_sec * 1000LL +
                                  (modtime.tv_nsec + 500000L) / 1000000L);
      l->modes[index] = access_mask & 0777;
      l->count++;

      // getattrlistbulk is lstat-like. The app currently follows symlinks with
      // fs.stat, so let the caller fall back when it sees a non-regular entry.
      if (type != VREG && type != VDIR) l->incomplete = 1;
      if (type == VREG && !has_size) l->incomplete = 1;

      entry += length;
    }
  }

  free(buffer);
  close(fd);
  return 0;
}

static napi_value make_double_array(napi_env env, size_t count, const double *src) {
  napi_value array_buffer;
  napi_value typed_array;
  void *data = NULL;
  if (napi_create_arraybuffer(env, count * sizeof(double), &data, &array_buffer) != napi_ok) return NULL;
  if (count) memcpy(data, src, count * sizeof(double));
  if (napi_create_typedarray(env, napi_float64_array, count, array_buffer, 0, &typed_array) != napi_ok) return NULL;
  return typed_array;
}

static napi_value make_u32_array(napi_env env, size_t count, const uint32_t *src) {
  napi_value array_buffer;
  napi_value typed_array;
  void *data = NULL;
  if (napi_create_arraybuffer(env, count * sizeof(uint32_t), &data, &array_buffer) != napi_ok) return NULL;
  if (count) memcpy(data, src, count * sizeof(uint32_t));
  if (napi_create_typedarray(env, napi_uint32_array, count, array_buffer, 0, &typed_array) != napi_ok) return NULL;
  return typed_array;
}

static napi_value make_u8_array(napi_env env, size_t count, const uint8_t *src) {
  napi_value array_buffer;
  napi_value typed_array;
  void *data = NULL;
  if (napi_create_arraybuffer(env, count, &data, &array_buffer) != napi_ok) return NULL;
  if (count) memcpy(data, src, count);
  if (napi_create_typedarray(env, napi_uint8_array, count, array_buffer, 0, &typed_array) != napi_ok) return NULL;
  return typed_array;
}

static char *get_path(napi_env env, napi_value value) {
  size_t length = 0;
  if (napi_get_value_string_utf8(env, value, NULL, 0, &length) != napi_ok) return NULL;
  char *path = malloc(length + 1);
  if (!path) return NULL;
  if (napi_get_value_string_utf8(env, value, path, length + 1, &length) != napi_ok) {
    free(path);
    return NULL;
  }
  return path;
}

static napi_value ListFlat(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
  if (argc < 1) {
    napi_throw_type_error(env, NULL, "directory path required");
    return NULL;
  }

  char *path = get_path(env, argv[0]);
  if (!path) {
    napi_throw_type_error(env, NULL, "directory path must be a string");
    return NULL;
  }

  listing_t listing;
  int result = scan_directory(path, &listing);
  free(path);
  if (result != 0) {
    napi_throw_error(env, NULL, "could not list directory");
    return NULL;
  }

  napi_value object;
  napi_create_object(env, &object);

  napi_value names;
  napi_create_buffer_copy(env, listing.names_len, listing.names ? listing.names : "", NULL, &names);
  napi_set_named_property(env, object, "names", names);
  napi_set_named_property(env, object, "offsets", make_u32_array(env, listing.count + 1, listing.offsets));
  napi_set_named_property(env, object, "types", make_u8_array(env, listing.count, listing.types));
  napi_set_named_property(env, object, "sizes", make_double_array(env, listing.count, listing.sizes));
  napi_set_named_property(env, object, "mtimes", make_double_array(env, listing.count, listing.mtimes));
  napi_set_named_property(env, object, "modes", make_u32_array(env, listing.count, listing.modes));

  napi_value count;
  napi_create_double(env, (double)listing.count, &count);
  napi_set_named_property(env, object, "count", count);

  napi_value incomplete;
  napi_get_boolean(env, listing.incomplete != 0, &incomplete);
  napi_set_named_property(env, object, "incomplete", incomplete);

  listing_free(&listing);
  return object;
}

#else

static napi_value ListFlat(napi_env env, napi_callback_info info) {
  (void)info;
  napi_throw_error(env, NULL, "native directory listing is only available on macOS");
  return NULL;
}

#endif

NAPI_MODULE_INIT() {
  napi_value fn;
  napi_create_function(env, "listFlat", NAPI_AUTO_LENGTH, ListFlat, NULL, &fn);
  napi_set_named_property(env, exports, "listFlat", fn);
  return exports;
}
