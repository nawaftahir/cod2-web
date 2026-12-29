cmake_minimum_required(VERSION 3.28)
project(cod2-export LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_CXX_SCAN_FOR_MODULES OFF)

find_package(Threads REQUIRED)

add_library(miniz STATIC third_party/miniz.c)
target_include_directories(miniz PUBLIC third_party)
target_compile_options(miniz PRIVATE -O2)

add_executable(cod2-export
    src/main.cpp
    src/core/vfs.cpp
    src/core/taxonomy.cpp
    src/core/webp.cpp
    src/core/cache.cpp
    src/formats/iwi.cpp
    src/formats/efx_scan.cpp
    src/formats/bsp_refs.cpp
    src/formats/refs.cpp
    src/formats/xmodel.cpp
    src/render/soft_raster.cpp
)

target_include_directories(cod2-export PRIVATE src third_party)
target_link_libraries(cod2-export PRIVATE miniz Threads::Threads ${CMAKE_DL_LIBS})
target_compile_options(cod2-export PRIVATE -O2 -Wall -Wextra -Werror)
