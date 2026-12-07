import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.wmt.contra"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.wmt.contra"
        minSdk = 24
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // local test build only: signed with the debug key
            signingConfig = signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    // music is streamed from the APK by MediaPlayer, so keep audio uncompressed in the package
    androidResources { noCompress += listOf("ogg", "wav") }
}

kotlin {
    compilerOptions { jvmTarget.set(JvmTarget.JVM_17) }
}
