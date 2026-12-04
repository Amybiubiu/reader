Pod::Spec.new do |s|
  s.name = 'ReedBrowserTranslation'
  s.version = '1.0.0'
  s.summary = 'Reed inline webpage translation bridge'
  s.description = s.summary
  s.license = { :type => 'Proprietary' }
  s.author = 'Reed'
  s.homepage = 'https://reeddaily.com'
  s.platforms = { :ios => '15.1' }
  s.source = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'WebKit'
  s.source_files = '*.swift'
  s.resource_bundles = { 'ReedBrowserTranslationResources' => ['Resources/*'] }
end
