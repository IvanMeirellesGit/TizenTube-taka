// Tizen 5.0 runs Chromium 63, which predates Array.prototype.flat and
// Array.prototype.flatMap (Chrome 69). The rollup build targets Chrome 47 for
// *syntax* only — Babel does not polyfill runtime APIs — and hideWatched.js,
// shorts.js and spatial-navigation-polyfill.js call both unguarded, so those
// paths throw TypeError on a Tizen 5.0 TV. core-js is only imported for
// object-getownpropertydescriptors, so the polyfills have to live here.
//
// Behaviour follows the spec closely enough for this bundle: depth-limited
// flattening for flat(), a one-level array flatten for flatMap(), holes are
// skipped, and both are defined as non-enumerable methods.

(function () {
  function flattenInto(target, value, depth) {
    if (depth > 0 && Array.isArray(value)) {
      for (var i = 0; i < value.length; i++) {
        if (i in value) {
          flattenInto(target, value[i], depth - 1);
        }
      }
    } else {
      target.push(value);
    }
  }

  if (typeof Array.prototype.flat !== 'function') {
    Object.defineProperty(Array.prototype, 'flat', {
      configurable: true,
      writable: true,
      value: function flat() {
        var depth = arguments.length === 0 ? 1 : Number(arguments[0]);
        if (isNaN(depth)) {
          depth = 0;
        }
        depth = depth < 0 ? 0 : Math.floor(depth);
        var source = Object(this);
        var length = source.length >>> 0;
        var result = [];
        for (var i = 0; i < length; i++) {
          if (i in source) {
            flattenInto(result, source[i], depth);
          }
        }
        return result;
      }
    });
  }

  if (typeof Array.prototype.flatMap !== 'function') {
    Object.defineProperty(Array.prototype, 'flatMap', {
      configurable: true,
      writable: true,
      value: function flatMap(callback, thisArg) {
        if (typeof callback !== 'function') {
          throw new TypeError(callback + ' is not a function');
        }
        var source = Object(this);
        var length = source.length >>> 0;
        var result = [];
        for (var i = 0; i < length; i++) {
          if (!(i in source)) {
            continue;
          }
          var mapped = callback.call(thisArg, source[i], i, source);
          if (Array.isArray(mapped)) {
            for (var j = 0; j < mapped.length; j++) {
              if (j in mapped) {
                result.push(mapped[j]);
              }
            }
          } else {
            result.push(mapped);
          }
        }
        return result;
      }
    });
  }
})();
