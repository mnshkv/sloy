plugins {
    id("com.android.application") version "9.4.1"
}

android {
    namespace = "dev.sloy.minihost"
    compileSdk = 37

    defaultConfig {
        applicationId = "dev.sloy.minihost"
        minSdk = 26
        targetSdk = 37
        versionCode = 1
        versionName = "1.0"
    }

    sourceSets.getByName("debug").assets.directories.add("../../diagnostics")
    buildFeatures { buildConfig = true }
}

dependencies {
    implementation("androidx.activity:activity:1.13.0")
    implementation("androidx.webkit:webkit:1.14.0")
}
