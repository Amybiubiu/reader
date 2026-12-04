require 'xcodeproj'
require 'fileutils'

folder = File.expand_path(ARGV.fetch(0))
FileUtils.mkdir_p(folder)
path = File.join(folder, 'ReedOffline.xcodeproj')
project = Xcodeproj::Project.new(path)
target = project.new_target(:ui_test_bundle, 'ReedOfflineTests', :ios, '15.1')
reference = project.main_group.new_file(File.expand_path('OfflineReadingTests.swift', __dir__))
target.add_file_references([reference])
target.build_configurations.each do |configuration|
  configuration.build_settings['PRODUCT_BUNDLE_IDENTIFIER'] = 'com.reeddaily.offline-uitests'
  configuration.build_settings['GENERATE_INFOPLIST_FILE'] = 'YES'
  configuration.build_settings['SWIFT_VERSION'] = '5.0'
end
scheme = Xcodeproj::XCScheme.new
scheme.add_build_target(target, false)
scheme.add_test_target(target)
scheme.test_action.build_configuration = 'Debug'
scheme.save_as(path, 'ReedOfflineTests', true)
project.save
