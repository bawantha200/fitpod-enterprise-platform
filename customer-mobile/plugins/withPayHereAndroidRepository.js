const { withProjectBuildGradle } = require('expo/config-plugins');

const repositoryName = 'FitPodPayHereJitPack';

module.exports = function withPayHereAndroidRepository(config) {
  return withProjectBuildGradle(config, config => {
    const gradle = config.modResults;
    if (gradle.language !== 'groovy') throw new Error('PayHere Android repository setup expects a Groovy build.gradle.');
    if (gradle.contents.includes(`name = '${repositoryName}'`)) return config;

    gradle.contents = `${gradle.contents.trimEnd()}

allprojects {
  repositories {
    exclusiveContent {
      forRepository {
        maven {
          name = '${repositoryName}'
          url = uri('https://jitpack.io')
        }
      }
      filter {
        includeModule('com.github.PayHereDevs', 'payhere-android-sdk')
      }
    }
  }
}
`;
    return config;
  });
};
