import java.util.Properties

plugins {
    id("com.android.application")
}

val displayUrl: String = (project.findProperty("displayUrl") as String?) ?: ""

android {
    namespace = "org.communitydisplay.tv"
    compileSdk = 36

    defaultConfig {
        applicationId = "org.communitydisplay.tv"
        // Fire OS 5 (first Fire TV Sticks) is API 22.
        minSdk = 22
        targetSdk = 36
        versionCode = 2
        versionName = "1.1"
        buildConfigField("String", "DISPLAY_URL", "\"$displayUrl\"")
    }

    // Optional release signing: keystore.properties (git-ignored) with storeFile/storePassword/keyAlias/keyPassword.
    val keystoreFile = rootProject.file("keystore.properties")
    val signing = if (keystoreFile.exists()) {
        val props = Properties().apply { keystoreFile.inputStream().use { load(it) } }
        signingConfigs.create("release") {
            storeFile = rootProject.file(props.getProperty("storeFile"))
            storePassword = props.getProperty("storePassword")
            keyAlias = props.getProperty("keyAlias")
            keyPassword = props.getProperty("keyPassword")
        }
    } else null

    buildTypes {
        release {
            // Without a keystore the release APK is signed with the debug key, which is fine for sideloading.
            signingConfig = signing ?: signingConfigs.getByName("debug")
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }

    buildFeatures { buildConfig = true }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

// A copy of the display page inside the app, shown on the saved data when the server is down.
val syncDisplay by tasks.registering(Sync::class) {
    from(rootProject.file("../../web")) {
        include("index.html", "app.js", "style.css", "fonts/**", "img/icon-192.png")
    }
    into(layout.projectDirectory.dir("src/main/assets/display"))
}
tasks.named("preBuild") { dependsOn(syncDisplay) }
